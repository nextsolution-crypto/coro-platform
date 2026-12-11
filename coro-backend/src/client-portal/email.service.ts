import { Injectable, Optional } from '@nestjs/common';
import { DemoCommunicationChannel } from '@prisma/client';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';

export type EmailSendResult = { success: boolean; messageId?: string };

@Injectable()
export class EmailService {
  constructor(
    @Optional()
    private readonly demoCommunicationPolicy?: DemoCommunicationPolicyService,
  ) {}

  private clientPortalBaseUrl(): string {
    const configured = process.env.CLIENT_PORTAL_PUBLIC_URL?.trim();
    return configured && /^https?:\/\//i.test(configured)
      ? configured.replace(/\/$/, '')
      : 'https://client.getcoro.io';
  }

  private recipientAllowed(email: string): boolean {
    const configured = process.env.CLIENT_EMAIL_RECIPIENT_ALLOWLIST;
    if (!configured?.trim()) return true;
    const allowed = new Set(
      configured
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
    );
    return allowed.has(email.trim().toLowerCase());
  }

  private async sendEmail(
    to: { email: string; name: string },
    subject: string,
    htmlContent: string,
    operation: string,
  ): Promise<EmailSendResult> {
    try {
      if (!this.demoCommunicationPolicy && process.env.NODE_ENV === 'production') {
        return { success: false };
      }
      if (this.demoCommunicationPolicy) {
        const organizationId =
          await this.demoCommunicationPolicy.organizationIdForRecipient(to.email);
        if (organizationId) {
          const decision = await this.demoCommunicationPolicy.evaluate({
            organizationId,
            channel: DemoCommunicationChannel.EMAIL,
            operation,
            recipient: to.email,
            payload: { subject, template: operation },
          });
          if (decision.disposition === 'BLOCKED') return { success: false };
          if (decision.disposition === 'SIMULATED') {
            return {
              success: true,
              messageId: `demo-simulated:${decision.eventId}`,
            };
          }
        }
      }
      const apiKey = process.env.BREVO_API_KEY || '';
      const configuredQaEndpoint =
        process.env.CLIENT_EMAIL_QA_PROVIDER_URL?.trim();
      const qaProviderUrl =
        process.env.NODE_ENV === 'test' &&
        process.env.MFA_QA_NETWORK_ISOLATED === 'true' &&
        configuredQaEndpoint &&
        /^http:\/\/(provider-fake|127\.0\.0\.1|localhost)(:\d+)?\//.test(
          configuredQaEndpoint,
        )
          ? configuredQaEndpoint
          : null;
      if ((!apiKey.trim() && !qaProviderUrl) || !this.recipientAllowed(to.email)) {
        return { success: false };
      }
      const providerUrl =
        qaProviderUrl ?? 'https://api.brevo.com/v3/smtp/email';
      const res = await fetch(providerUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': qaProviderUrl ? 'qa-provider-fake' : apiKey,
        },
        body: JSON.stringify({
          sender: {
            name: 'CORO — Portail Client',
            email: process.env.BREVO_SENDER_EMAIL || 'info@getcoro.io',
          },
          to: [{ email: to.email, name: to.name }],
          subject,
          htmlContent,
        }),
      });

      if (!res.ok) {
        console.error('Erreur Brevo, status:', res.status);
        return { success: false };
      }

      const payload: unknown =
        typeof (res as { json?: unknown }).json === 'function'
          ? await res.json().catch(() => null)
          : null;
      const messageId =
        payload &&
        typeof payload === 'object' &&
        'messageId' in payload &&
        typeof payload.messageId === 'string'
          ? payload.messageId
          : undefined;
      return { success: true, ...(messageId ? { messageId } : {}) };
    } catch {
      console.error('Erreur reseau Brevo');
      return { success: false };
    }
  }

  async sendClientPasswordReset(data: {
    toEmail: string;
    toName: string;
    resetUrl: string;
  }): Promise<EmailSendResult> {
    const safeName = data.toName.replace(
      /[&<>"']/g,
      (char) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[char]!,
    );
    const htmlContent = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#263238">
      <h1 style="font-size:22px">Reinitialisation de votre mot de passe CORO</h1>
      <p>Bonjour ${safeName},</p>
      <p>Vous avez demande la reinitialisation de votre mot de passe du Portail Client CORO.</p>
      <p><a href="${data.resetUrl}">Choisir un nouveau mot de passe</a></p>
      <p>Ce lien expire dans 30 minutes et ne peut etre utilise qu'une fois.</p>
      <p>Si vous n'avez pas fait cette demande, ignorez ce courriel.</p>
    </div>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      'Réinitialisation de votre mot de passe CORO',
      htmlContent,
      'CLIENT_PASSWORD_RESET',
    );
  }

  async sendClientMagicLink(data: {
    toEmail: string;
    toName: string;
    magicUrl: string;
  }): Promise<EmailSendResult> {
    const safeName = data.toName.replace(
      /[&<>"']/g,
      (char) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[char]!,
    );
    const htmlContent = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#263238">
      <h1 style="font-size:22px">Votre lien de connexion CORO</h1>
      <p>Bonjour ${safeName},</p>
      <p>Utilisez ce lien pour accéder au Portail Client CORO.</p>
      <p><a href="${data.magicUrl}">Se connecter au Portail Client</a></p>
      <p>Ce lien expire dans 15 minutes et ne peut être utilisé qu’une fois.</p>
      <p>Si vous n’avez pas fait cette demande, ignorez ce courriel.</p>
    </div>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      'Votre lien de connexion CORO',
      htmlContent,
      'CLIENT_MAGIC_LINK',
    );
  }

  async sendClientInvitation(data: {
    toEmail: string;
    toName: string;
    clientName: string;
    temporaryPassword: string;
    organizationName: string;
  }): Promise<EmailSendResult> {
    const portalUrl = this.clientPortalBaseUrl();
    const subject = `Votre accès au portail client CORO — ${data.clientName}`;
    const htmlContent = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  body { font-family: -apple-system, sans-serif; background: #F8F9FA; margin: 0; padding: 0; }
  .container { max-width: 600px; margin: 40px auto; background: #FFFFFF; border-radius: 8px; border: 1px solid #E9ECEF; }
  .header { background: #2C3E50; padding: 32px; text-align: center; }
  .logo { font-size: 28px; font-weight: 900; color: #FFFFFF; letter-spacing: -1px; }
  .logo span { color: #C0392B; }
  .body { padding: 40px; }
  .credentials { background: #F8F9FA; border: 1px solid #E9ECEF; border-radius: 8px; padding: 24px; margin: 24px 0; }
  .cred-label { font-size: 12px; font-weight: 600; color: #ADB5BD; text-transform: uppercase; margin-bottom: 4px; }
  .cred-value { font-size: 16px; font-weight: 700; color: #2C3E50; margin-bottom: 16px; font-family: monospace; }
  .btn { display: inline-block; background: #C0392B; color: #FFFFFF !important; padding: 14px 32px; border-radius: 6px; text-decoration: none; font-weight: 700; }
  .footer { background: #F8F9FA; padding: 24px; text-align: center; font-size: 13px; color: #ADB5BD; border-top: 1px solid #E9ECEF; }
  .warning { background: #FEF9E7; border: 1px solid #FAD7A0; border-radius: 6px; padding: 12px 16px; font-size: 13px; color: #F39C12; margin-top: 16px; }
</style>
</head>
<body>
  <div class="container">
    <div class="header"><div class="logo">CO<span>RO</span></div></div>
    <div class="body">
      <p style="font-size:22px;font-weight:700;color:#2C3E50;">Bonjour ${data.toName},</p>
      <p style="font-size:15px;color:#6C757D;line-height:1.7;"><strong>${data.organizationName}</strong> vous a créé un accès au portail client CORO pour <strong>${data.clientName}</strong>.</p>
      <div class="credentials">
        <p class="cred-label">Portail</p><p class="cred-value">${portalUrl}</p>
        <p class="cred-label">Courriel</p><p class="cred-value">${data.toEmail}</p>
        <p class="cred-label">Mot de passe temporaire</p><p class="cred-value">${data.temporaryPassword}</p>
      </div>
      <a href="${portalUrl}" class="btn">Accéder au portail →</a>
      <div class="warning">⚠️ Changez votre mot de passe lors de votre première connexion.</div>
    </div>
    <div class="footer">© 2026 CORO — <a href="https://getcoro.io" style="color:#ADB5BD;">getcoro.io</a></div>
  </div>
</body>
</html>`;

    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'CLIENT_INVITATION',
    );
  }

  async sendDocumentAvailable(data: {
    toEmail: string;
    toName: string;
    projectName: string;
    documentType: string;
    clientName: string;
    magicLink?: string;
  }) {
    const subject = `Nouveau document disponible — ${data.projectName}`;
    const magicLinkBtn = data.magicLink
      ? `<a href="${data.magicLink}" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:15px;">
           Accéder au document →
         </a>
         <p style="font-size:12px;color:#ADB5BD;margin:12px 0 0;">Ce lien est valide 15 minutes et à usage unique. Après expiration, connectez-vous sur <a href="https://client.getcoro.io" style="color:#ADB5BD;">client.getcoro.io</a></p>`
      : `<a href="https://client.getcoro.io" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 32px;border-radius:6px;text-decoration:none;font-weight:700;">Consulter →</a>`;

    const htmlContent = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  body { font-family: -apple-system, sans-serif; background: #F8F9FA; margin: 0; padding: 0; }
  .container { max-width: 600px; margin: 40px auto; background: #FFFFFF; border-radius: 8px; border: 1px solid #E9ECEF; }
  .header { background: #2C3E50; padding: 32px; text-align: center; }
  .logo { font-size: 28px; font-weight: 900; color: #FFFFFF; letter-spacing: -1px; }
  .logo span { color: #C0392B; }
  .body { padding: 40px; }
  .doc-card { background: #EAFAF1; border: 1px solid #A9DFBF; border-radius: 8px; padding: 20px; margin: 24px 0; }
  .footer { background: #F8F9FA; padding: 24px; text-align: center; font-size: 13px; color: #ADB5BD; border-top: 1px solid #E9ECEF; }
</style>
</head>
<body>
  <div class="container">
    <div class="header"><div class="logo">CO<span>RO</span></div></div>
    <div class="body">
      <p style="font-size:22px;font-weight:700;color:#2C3E50;">Nouveau document disponible ✅</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${data.toName},</p>
      <p style="font-size:15px;color:#6C757D;">Un document a été approuvé et est disponible pour votre consultation et signature.</p>
      <div class="doc-card">
        <p style="font-size:13px;font-weight:700;color:#27AE60;margin:0 0 8px 0;">✓ Document approuvé</p>
        <p style="font-size:16px;font-weight:700;color:#2C3E50;margin:0 0 4px 0;">${data.projectName}</p>
        <p style="font-size:14px;color:#6C757D;margin:0;">${data.documentType} — ${data.clientName}</p>
      </div>
      ${magicLinkBtn}
    </div>
    <div class="footer">© 2026 CORO — <a href="https://getcoro.io" style="color:#ADB5BD;">getcoro.io</a></div>
  </div>
</body>
</html>`;

    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'DOCUMENT_AVAILABLE',
    );
  }

  async sendDocumentReminder(data: {
    toEmail: string;
    toName: string;
    projectName: string;
    documentType: string;
    clientName: string;
    daysWaiting: number;
    reminderNumber: number;
  }) {
    const esc = (v: string) =>
      String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    const subject = `Rappel — document en attente de votre approbation : ${data.projectName}`;
    const htmlContent = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,sans-serif;background:#F8F9FA;margin:0;padding:0;">
  <div style="max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:8px;border:1px solid #E9ECEF;">
    <div style="background:#2C3E50;padding:32px;text-align:center;">
      <div style="font-size:28px;font-weight:900;color:#FFFFFF;letter-spacing:-1px;">CO<span style="color:#C0392B;">RO</span></div>
    </div>
    <div style="padding:40px;">
      <p style="font-size:22px;font-weight:700;color:#2C3E50;">Document en attente de votre approbation</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${esc(data.toName)},</p>
      <p style="font-size:15px;color:#6C757D;">Le document ci-dessous vous attend depuis ${data.daysWaiting} jour${data.daysWaiting > 1 ? 's' : ''}. Merci de le consulter, puis de le signer ou de le renvoyer à votre conseiller avec vos commentaires.</p>
      <div style="background:#FEF9E7;border:1px solid #FAD7A0;border-radius:8px;padding:20px;margin:24px 0;">
        <p style="font-size:16px;font-weight:700;color:#2C3E50;margin:0 0 4px 0;">${esc(data.projectName)}</p>
        <p style="font-size:14px;color:#6C757D;margin:0;">${esc(data.documentType)} — ${esc(data.clientName)}</p>
      </div>
      <a href="${this.clientPortalBaseUrl()}" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 32px;border-radius:6px;text-decoration:none;font-weight:700;">Consulter le document →</a>
      <p style="font-size:12px;color:#ADB5BD;margin:24px 0 0;">Rappel n° ${data.reminderNumber}. Vous ne recevrez plus de rappel une fois le document signé ou renvoyé.</p>
    </div>
    <div style="background:#F8F9FA;padding:24px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;">© 2026 CORO — <a href="https://getcoro.io" style="color:#ADB5BD;">getcoro.io</a></div>
  </div>
</body>
</html>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'DOCUMENT_REMINDER',
    );
  }

  async sendDocumentRefused(data: {
    toEmail: string;
    toName: string;
    projectName: string;
    clientName: string;
    comment: string;
    portalUrl: string;
  }) {
    const subject = `Document refusé par le client — ${data.projectName}`;
    const htmlContent = `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8">
<style>
  body{margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
  .container{max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E9ECEF;}
  .header{background:#2C3E50;padding:28px 32px;}
  .logo{font-size:28px;font-weight:900;color:#FFFFFF;letter-spacing:-1px;}
  .logo span{color:#C0392B;}
  .body{padding:32px;}
  .doc-card{background:#FDEDEC;border:1px solid #F1948A;border-radius:8px;padding:20px;margin:20px 0;}
  .comment-card{background:#FEF9E7;border:1px solid #FAD7A0;border-radius:8px;padding:20px;margin:20px 0;}
  .btn{display:inline-block;background:#C0392B;color:#FFFFFF;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;margin-top:24px;}
  .footer{background:#F8F9FA;padding:20px 32px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;}
</style>
</head>
<body>
  <div class="container">
    <div class="header"><div class="logo">CO<span>RO</span></div></div>
    <div class="body">
      <p style="font-size:22px;font-weight:700;color:#C0392B;">Document refusé par le client</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${data.toName},</p>
      <p style="font-size:15px;color:#6C757D;">Le client a refusé le document suivant et demande des corrections.</p>
      <div class="doc-card">
        <p style="font-size:13px;font-weight:700;color:#C0392B;margin:0 0 8px 0;">Document refusé</p>
        <p style="font-size:16px;font-weight:700;color:#2C3E50;margin:0 0 4px 0;">${data.projectName}</p>
        <p style="font-size:14px;color:#6C757D;margin:0;">${data.clientName}</p>
      </div>
      <div class="comment-card">
        <p style="font-size:13px;font-weight:700;color:#F39C12;margin:0 0 8px 0;">Commentaire du client</p>
        <p style="font-size:14px;color:#2C3E50;margin:0;">${data.comment}</p>
      </div>
      <a href="${data.portalUrl}" class="btn">Ouvrir la plateforme</a>
    </div>
    <div class="footer">© 2026 CORO — <a href="https://getcoro.io" style="color:#ADB5BD;">getcoro.io</a></div>
  </div>
</body>
</html>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'DOCUMENT_REFUSED',
    );
  }

  async sendDisplayScreensSilent(data: {
    toEmail: string;
    toName: string;
    buildingName: string;
    screens: { label: string; lastSeen: string }[];
    silenceMinutes: number;
  }) {
    const esc = (value: string) =>
      value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
    const rows = data.screens
      .map(
        (screen) =>
          `<li style="font-size:14px;color:#2C3E50;margin:4px 0;">${esc(screen.label)} — dernier signal / last signal : ${esc(screen.lastSeen)}</li>`,
      )
      .join('');
    const subject = `Écran(s) d’urgence muet(s) — ${data.buildingName} / Emergency screen(s) silent`;
    const htmlContent = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:6px;overflow:hidden;border:1px solid #E9ECEF;">
    <div style="background:#2C3E50;padding:28px 32px;font-size:28px;font-weight:900;color:#FFFFFF;">CO<span style="color:#C0392B;">RO</span></div>
    <div style="padding:32px;">
      <p style="font-size:20px;font-weight:700;color:#C0392B;">Écran d’urgence sans signal / Emergency screen not reporting</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${esc(data.toName)},</p>
      <p style="font-size:15px;color:#6C757D;">Au bâtiment <strong>${esc(data.buildingName)}</strong>, ces écrans CORO Display n’ont envoyé aucun signal depuis plus de ${data.silenceMinutes} minutes. En cas d’incident, ils pourraient ne pas afficher le mode urgence. Vérifiez l’alimentation et le réseau.</p>
      <p style="font-size:15px;color:#6C757D;">At <strong>${esc(data.buildingName)}</strong>, these CORO Display screens have not reported for more than ${data.silenceMinutes} minutes. During an incident they might not show emergency mode. Check power and network.</p>
      <ul style="background:#FDEDEC;border:1px solid #F1948A;border-radius:6px;padding:16px 32px;">${rows}</ul>
    </div>
    <div style="background:#F8F9FA;padding:20px 32px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;">© 2026 CORO — getcoro.io</div>
  </div>
</body></html>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'DISPLAY_SCREEN_SILENT',
    );
  }

  /** État d'une borne Sentinelle (hors ligne, rétablie, débranchée, batterie) : responsable du bâtiment et équipe de sécurité. */
  async sendSentinelleKioskStatus(data: {
    toEmail: string;
    toName: string;
    buildingName: string;
    kind: 'ALERT' | 'OK';
    titleFr: string;
    titleEn: string;
    messageFr: string;
    messageEn: string;
  }) {
    const esc = (value: string) =>
      value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
    const color = data.kind === 'OK' ? '#1E8449' : '#C0392B';
    const subject = `${data.titleFr} — ${data.buildingName} / ${data.titleEn}`;
    const htmlContent = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:6px;overflow:hidden;border:1px solid #E9ECEF;">
    <div style="background:#2C3E50;padding:28px 32px;font-size:28px;font-weight:900;color:#FFFFFF;">CO<span style="color:#C0392B;">RO</span></div>
    <div style="padding:32px;">
      <p style="font-size:20px;font-weight:700;color:${color};">${esc(data.titleFr)} / ${esc(data.titleEn)}</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${esc(data.toName)},</p>
      <p style="font-size:15px;color:#6C757D;">Bâtiment <strong>${esc(data.buildingName)}</strong> — ${esc(data.messageFr)}</p>
      <p lang="en" style="font-size:15px;color:#6C757D;">Building <strong>${esc(data.buildingName)}</strong> — ${esc(data.messageEn)}</p>
      <p style="font-size:13px;color:#ADB5BD;">Le journal de la borne est consultable dans le portail CORO, page du registre d’occupation. / The kiosk log is available in the CORO portal, occupancy register page.</p>
    </div>
    <div style="background:#F8F9FA;padding:20px 32px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;">© 2026 CORO — getcoro.io</div>
  </div>
</body></html>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'SENTINELLE_KIOSK_STATUS',
    );
  }

  /** Centre d'aide : réponse ou mise à jour d'une demande (sans le contenu des échanges). */
  async sendSupportTicketUpdate(data: {
    toEmail: string;
    toName: string;
    reference: string;
    subject: string;
    headline: string;
    url: string;
  }) {
    const esc = (value: string) =>
      value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
    const safeUrl = /^https:\/\/[a-z0-9.-]+\.getcoro\.io\/support\/[A-Za-z0-9-]+$/i.test(data.url)
      ? data.url
      : 'https://app.getcoro.io/support';
    const subject = `${data.reference} — ${data.headline} / Support request update`;
    const htmlContent = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:6px;overflow:hidden;border:1px solid #E9ECEF;">
    <div style="background:#2C3E50;padding:28px 32px;font-size:28px;font-weight:900;color:#FFFFFF;">CO<span style="color:#C0392B;">RO</span></div>
    <div style="padding:32px;">
      <p style="font-size:13px;font-weight:700;color:#ADB5BD;letter-spacing:.06em;">CENTRE D’AIDE · ${esc(data.reference)}</p>
      <p style="font-size:20px;font-weight:700;color:#2C3E50;">${esc(data.headline)}</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${esc(data.toName)},</p>
      <p style="font-size:15px;color:#6C757D;">Votre demande « ${esc(data.subject)} » a été mise à jour. Pour des raisons de confidentialité, le contenu des échanges reste dans CORO.</p>
      <p style="font-size:15px;color:#6C757D;">Your support request has been updated. For confidentiality, the conversation stays in CORO.</p>
      <p style="margin:28px 0;"><a href="${safeUrl}" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 28px;border-radius:4px;text-decoration:none;font-weight:700;">Voir la demande / View request</a></p>
    </div>
    <div style="background:#F8F9FA;padding:20px 32px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;">© 2026 CORO — getcoro.io</div>
  </div>
</body></html>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'SUPPORT_TICKET_UPDATE',
    );
  }

  async sendDocumentSigned(data: {
    toEmail: string;
    toName: string;
    projectName: string;
    clientName: string;
    signerName: string;
    portalUrl: string;
  }) {
    const subject = `Document signé par le client — ${data.projectName}`;
    const htmlContent = `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8">
<style>
  body{margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
  .container{max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E9ECEF;}
  .header{background:#2C3E50;padding:28px 32px;}
  .logo{font-size:28px;font-weight:900;color:#FFFFFF;letter-spacing:-1px;}
  .logo span{color:#C0392B;}
  .body{padding:32px;}
  .doc-card{background:#EAFAF1;border:1px solid #A9DFBF;border-radius:8px;padding:20px;margin:20px 0;}
  .btn{display:inline-block;background:#27AE60;color:#FFFFFF;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;margin-top:24px;}
  .footer{background:#F8F9FA;padding:20px 32px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;}
</style>
</head>
<body>
  <div class="container">
    <div class="header"><div class="logo">CO<span>RO</span></div></div>
    <div class="body">
      <p style="font-size:22px;font-weight:700;color:#27AE60;">Document signé et officiel</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${data.toName},</p>
      <p style="font-size:15px;color:#6C757D;">Le client a approuvé et signé le document suivant. Le PDF officiel sans filigrane a été généré automatiquement.</p>
      <div class="doc-card">
        <p style="font-size:13px;font-weight:700;color:#27AE60;margin:0 0 8px 0;">Document officiel</p>
        <p style="font-size:16px;font-weight:700;color:#2C3E50;margin:0 0 4px 0;">${data.projectName}</p>
        <p style="font-size:14px;color:#6C757D;margin:0 0 8px 0;">${data.clientName}</p>
        <p style="font-size:13px;color:#6C757D;margin:0;">Signé par : <strong>${data.signerName}</strong></p>
      </div>
      <a href="${data.portalUrl}" class="btn">Ouvrir la plateforme</a>
    </div>
    <div class="footer">© 2026 CORO — <a href="https://getcoro.io" style="color:#ADB5BD;">getcoro.io</a></div>
  </div>
</body>
</html>`;
    return this.sendEmail(
      { email: data.toEmail, name: data.toName },
      subject,
      htmlContent,
      'DOCUMENT_SIGNED',
    );
  }

  async sendWelcomeTeamMember(data: {
    toEmail: string;
    toFirstName: string;
    toLastName: string;
    organizationName: string;
    temporaryPassword: string;
    loginUrl: string;
  }) {
    const subject = `Bienvenue dans l'équipe CORO — ${data.organizationName}`;
    const htmlContent = `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8">
<style>
  body{margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
  .container{max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E9ECEF;}
  .header{background:#C0392B;padding:28px 32px;}
  .logo{font-size:28px;font-weight:900;color:#FFFFFF;letter-spacing:-1px;}
  .body{padding:32px;}
  .cred-card{background:#F8F9FA;border:1px solid #DEE2E6;border-radius:8px;padding:20px;margin:20px 0;}
  .cred-label{font-size:12px;font-weight:700;color:#ADB5BD;text-transform:uppercase;letter-spacing:0.05em;margin:0 0 4px 0;}
  .cred-value{font-size:16px;font-weight:700;color:#2C3E50;margin:0 0 16px 0;}
  .password{font-size:20px;font-weight:900;color:#C0392B;background:#FDEDEC;padding:8px 16px;border-radius:6px;letter-spacing:2px;}
  .btn{display:inline-block;background:#C0392B;color:#FFFFFF;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;margin-top:24px;}
  .warning{background:#FEF9E7;border:1px solid #FAD7A0;border-radius:8px;padding:16px;margin-top:20px;font-size:13px;color:#7D6608;}
  .footer{background:#F8F9FA;padding:20px 32px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;}
</style>
</head>
<body>
  <div class="container">
    <div class="header"><div class="logo">CORO</div></div>
    <div class="body">
      <p style="font-size:22px;font-weight:700;color:#2C3E50;">Bienvenue dans l'équipe !</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${data.toFirstName},</p>
      <p style="font-size:15px;color:#6C757D;">
        Un compte CORO a été créé pour vous dans l'organisation <strong>${data.organizationName}</strong>. 
        Voici vos identifiants de connexion :
      </p>
      <div class="cred-card">
        <p class="cred-label">Adresse courriel</p>
        <p class="cred-value">${data.toEmail}</p>
        <p class="cred-label">Mot de passe temporaire</p>
        <div class="password">${data.temporaryPassword}</div>
      </div>
      <div class="warning">
        ⚠️ Ce mot de passe est temporaire. Vous devrez le changer lors de votre première connexion.
      </div>
      <a href="${data.loginUrl}" class="btn">Accéder à CORO →</a>
      <p style="font-size:13px;color:#ADB5BD;margin-top:24px;">
        Si vous n'attendiez pas cet accès, ignorez ce courriel ou contactez votre administrateur.
      </p>
    </div>
    <div class="footer">© 2026 CORO — <a href="https://getcoro.io" style="color:#ADB5BD;">getcoro.io</a></div>
  </div>
</body>
</html>`;
    return this.sendEmail(
      { email: data.toEmail, name: `${data.toFirstName} ${data.toLastName}` },
      subject,
      htmlContent,
      'TEAM_MEMBER_WELCOME',
    );
  }

  async sendOrganizationUserInvitation(data: {
    toEmail: string;
    toFirstName: string;
    toLastName: string;
    organizationName: string;
    activationUrl: string;
  }): Promise<EmailSendResult> {
    const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]!);
    const name = `${data.toFirstName} ${data.toLastName}`.trim();
    const htmlContent = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#263238">
      <h1 style="font-size:22px">Invitation CORO</h1>
      <p>Bonjour ${escape(data.toFirstName)},</p>
      <p>Vous êtes invité à rejoindre l'organisation <strong>${escape(data.organizationName)}</strong>.</p>
      <p><a href="${data.activationUrl}">Activer mon accès et choisir mon mot de passe</a></p>
      <p>Ce lien est personnel, temporaire et utilisable une seule fois.</p>
      <p>Si vous n'attendiez pas cette invitation, ignorez ce courriel.</p>
    </div>`;
    return this.sendEmail(
      { email: data.toEmail, name },
      `Invitation CORO — ${data.organizationName}`,
      htmlContent,
      'ORGANIZATION_USER_INVITATION',
    );
  }

  /** Facture déposée dans l'espace de l'organisation (avis bilingue, sans pièce jointe). */
  async sendInvoiceAvailable(data: {
    toEmail: string;
    toName: string;
    organizationName: string;
    invoiceNumber: string;
    totalLabel: string;
    dueDateLabel: string;
  }): Promise<EmailSendResult> {
    const esc = (value: string) =>
      value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
    const url = 'https://app.getcoro.io/settings/billing';
    const subject = `Nouvelle facture CORO ${data.invoiceNumber} / New CORO invoice`;
    const htmlContent = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:600px;margin:40px auto;background:#FFFFFF;border-radius:6px;overflow:hidden;border:1px solid #E9ECEF;">
    <div style="background:#2C3E50;padding:28px 32px;font-size:28px;font-weight:900;color:#FFFFFF;">CO<span style="color:#C0392B;">RO</span></div>
    <div style="padding:32px;">
      <p style="font-size:20px;font-weight:700;color:#2C3E50;">Nouvelle facture disponible / New invoice available</p>
      <p style="font-size:15px;color:#6C757D;">Bonjour ${esc(data.toName)},</p>
      <p style="font-size:15px;color:#6C757D;">La facture <strong>${esc(data.invoiceNumber)}</strong> de <strong>${esc(data.totalLabel)}</strong> pour ${esc(data.organizationName)} est déposée dans votre espace CORO. Échéance : ${esc(data.dueDateLabel)}.</p>
      <p lang="en" style="font-size:15px;color:#6C757D;">Invoice <strong>${esc(data.invoiceNumber)}</strong> for <strong>${esc(data.totalLabel)}</strong> (${esc(data.organizationName)}) is available in your CORO workspace. Due date: ${esc(data.dueDateLabel)}.</p>
      <p style="margin:28px 0;"><a href="${url}" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700;">Voir la facture / View invoice</a></p>
      <p style="font-size:13px;color:#ADB5BD;">Paramètres → Facturation. / Settings → Billing.</p>
    </div>
    <div style="background:#F8F9FA;padding:20px 32px;text-align:center;font-size:13px;color:#ADB5BD;border-top:1px solid #E9ECEF;">© 2026 CORO — getcoro.io</div>
  </div>
</body></html>`;
    return this.sendEmail({ email: data.toEmail, name: data.toName }, subject, htmlContent, 'COMMERCIAL_INVOICE_AVAILABLE');
  }
}
