import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_MANDATE_RULES, MANDATE_RULE_LIMITS, MANDATE_RULE_SELECT, MandateRules, loadMandateRules } from '../mandate/mandate-rules';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import * as bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';
import { DemoCommunicationChannel } from '@prisma/client';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';

@Injectable()
export class OrganizationsService {
  constructor(
    private prisma: PrismaService,
    private adminAudit: AdminAuditService,
    private readonly demoCommunicationPolicy: DemoCommunicationPolicyService,
  ) {}

  private readonly settingsFields = [
    'companyName', 'companyLogoB64', 'companyLogoFullB64', 'companyPhone',
    'companyEmail', 'companyAddress', 'companyWebsite', 'companyTagline', 'companyLicense',
  ] as const;

  async findAll() {
    return this.prisma.organization.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        isInternal: true,
        licenseType: true,
        isActive: true,
        createdAt: true,
        _count: { select: { users: true, projects: true, clients: true, buildings: true, clientUsers: true } },
      },
    });
  }

  async findOne(id: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        isInternal: true,
        licenseType: true,
        isActive: true,
        createdAt: true,
        users: { select: { id: true, email: true, firstName: true, lastName: true, role: true } },
        _count: { select: { projects: true, clients: true, buildings: true } },
      },
    });
    if (!org) throw new NotFoundException('Organisation introuvable');
    return org;
  }

  async findMyInfo(id: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id },
      select: { id: true, name: true, isInternal: true, licenseType: true, isActive: true },
    });
    if (!org) throw new NotFoundException('Organisation introuvable');
    return org;
  }

  async getSettings(id: string) {
    const settings = await this.prisma.organization.findUnique({
      where: { id },
      select: {
        id: true, name: true, companyName: true, companyLogoB64: true,
        licenseType: true,
        companyLogoFullB64: true, companyPhone: true, companyEmail: true,
        companyAddress: true, companyWebsite: true, companyTagline: true,
        companyLicense: true,
        settingsConflicts: {
          where: { resolvedAt: null },
          select: { field: true, createdAt: true },
          orderBy: { field: 'asc' },
        },
        _count: { select: { users: true, projects: true } },
      },
    });
    if (!settings) throw new NotFoundException('Organisation introuvable');
    return settings;
  }

  async updateSettings(id: string, input: Record<string, unknown>, actor: any) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Paramètres organisationnels invalides.');
    }
    const data: Record<string, string | null> = {};
    for (const [field, value] of Object.entries(input)) {
      if (!(this.settingsFields as readonly string[]).includes(field)) {
        throw new BadRequestException(`Champ organisationnel interdit : ${field}`);
      }
      if (value !== null && typeof value !== 'string') {
        throw new BadRequestException(`Valeur organisationnelle invalide : ${field}`);
      }
      const limit = field.includes('Logo') ? 3_000_000 : 500;
      if (typeof value === 'string' && value.length > limit) {
        throw new BadRequestException(`Valeur organisationnelle trop longue : ${field}`);
      }
      if (field.includes('Logo') && value && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) {
        throw new BadRequestException('Logo invalide.');
      }
      data[field] = typeof value === 'string' ? value.trim() || null : null;
    }
    if (!Object.keys(data).length) throw new BadRequestException('Aucune modification fournie.');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.organization.findUnique({ where: { id }, select: Object.fromEntries(this.settingsFields.map((field) => [field, true])) as any });
      if (!before) throw new NotFoundException('Organisation introuvable');
      const updated = await tx.organization.update({ where: { id }, data, select: Object.fromEntries(['id', ...this.settingsFields].map((field) => [field, true])) as any });
      await tx.organizationSettingsConflict.updateMany({
        where: { organizationId: id, field: { in: Object.keys(data) }, resolvedAt: null },
        data: { resolvedAt: new Date(), resolvedById: actor.userId },
      });
      await this.adminAudit.record(tx, {
        actorUserId: actor.userId, action: 'ORGANIZATION_SETTINGS_UPDATED', targetType: 'Organization',
        targetId: id, organizationId: id, beforeData: before as any, afterData: data as any,
      });
      return updated;
    });
  }

  // Règles des mandats : lisibles par tous les conseillers, modifiables par l'administrateur.
  getMandateRules(organizationId: string) {
    return loadMandateRules(this.prisma, organizationId);
  }

  async updateMandateRules(organizationId: string, input: Record<string, unknown>, actor: any) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Règles des mandats invalides.');
    }
    const data: Partial<MandateRules> = {};
    for (const [field, value] of Object.entries(input)) {
      const limits = MANDATE_RULE_LIMITS[field as keyof MandateRules];
      if (!limits) throw new BadRequestException(`Règle inconnue : ${field}`);
      if (!Number.isInteger(value) || (value as number) < limits[0] || (value as number) > limits[1]) {
        throw new BadRequestException(`Valeur invalide pour ${field} (entre ${limits[0]} et ${limits[1]}).`);
      }
      data[field as keyof MandateRules] = value as number;
    }
    if (!Object.keys(data).length) throw new BadRequestException('Aucune modification fournie.');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.organization.findUnique({ where: { id: organizationId }, select: MANDATE_RULE_SELECT });
      if (!before) throw new NotFoundException('Organisation introuvable');
      const updated = await tx.organization.update({ where: { id: organizationId }, data, select: MANDATE_RULE_SELECT });
      await this.adminAudit.record(tx, {
        actorUserId: actor.userId, action: 'ORGANIZATION_MANDATE_RULES_UPDATED', targetType: 'Organization',
        targetId: organizationId, organizationId, beforeData: before as any, afterData: data as any,
      });
      return { ...DEFAULT_MANDATE_RULES, ...updated };
    });
  }

  async getProjectVisibility(organizationId: string) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { projectVisibility: true },
    });
    if (!organization) throw new NotFoundException('Organisation introuvable');
    return { projectVisibility: organization.projectVisibility };
  }

  async updateProjectVisibility(organizationId: string, value: unknown, actor: any) {
    if (value !== 'OPEN' && value !== 'RESTRICTED')
      throw new BadRequestException('Visibilité invalide : OPEN ou RESTRICTED.');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.organization.findUnique({ where: { id: organizationId }, select: { projectVisibility: true } });
      if (!before) throw new NotFoundException('Organisation introuvable');
      const updated = await tx.organization.update({
        where: { id: organizationId },
        data: { projectVisibility: value },
        select: { projectVisibility: true },
      });
      await this.adminAudit.record(tx, {
        actorUserId: actor.userId, action: 'ORGANIZATION_PROJECT_VISIBILITY_UPDATED', targetType: 'Organization',
        targetId: organizationId, organizationId, beforeData: before as any, afterData: updated as any,
      });
      return updated;
    });
  }

    async createWithAdmin(data: {
  organizationName: string;
  licenseType: string;
  province?: string;
  adminEmail: string;
  adminPassword: string;
  adminFirstName: string;
  adminLastName: string;
  adminTitle?: string;
  referralCode?: string;
referralSource?: 'LINK' | 'CODE' | 'EMAIL' | 'MANUAL' | 'ADMIN';
referralFirstTouchAt?: string;
additionalMembers?: {
    firstName: string;
    lastName: string;
    email: string;
    role: string;
  }[];
}, actor: any) {
  // Code de recommandation propre à la nouvelle organisation
  const newOrganizationReferralCode = await this.generateUniqueReferralCode();

  // Organisation ayant recommandé CORO, si un code a été fourni
  let referrerOrganization: {
    id: string;
    referralCode: string | null;
  } | null = null;

  let referralFirstTouchAt: Date | null = null;
let referralExpiresAt: Date | null = null;

if (data.referralCode) {
  const normalizedReferralCode = data.referralCode.trim().toUpperCase();

  referrerOrganization = await this.prisma.organization.findUnique({
    where: {
      referralCode: normalizedReferralCode,
    },
    select: {
      id: true,
      referralCode: true,
    },
  });

  if (!referrerOrganization) {
    throw new NotFoundException('Code de recommandation invalide.');
  }

  // Utiliser la vraie date du premier contact si elle a été transmise.
  if (data.referralFirstTouchAt) {
    const parsedFirstTouchAt = new Date(data.referralFirstTouchAt);

    if (Number.isNaN(parsedFirstTouchAt.getTime())) {
      throw new BadRequestException(
        'Date de premier contact de recommandation invalide.',
      );
    }

    referralFirstTouchAt = parsedFirstTouchAt;
  } else {
    // Compatibilité avec les créations manuelles/admin sans cookie web.
    referralFirstTouchAt = new Date();
  }

  referralExpiresAt = new Date(referralFirstTouchAt);
  referralExpiresAt.setDate(referralExpiresAt.getDate() + 90);

  if (referralExpiresAt.getTime() < Date.now()) {
    throw new BadRequestException(
      'La période d’attribution de cette recommandation est expirée.',
    );
  }
}

// Préparer les mots de passe AVANT la transaction
  // afin de ne pas garder une transaction PostgreSQL ouverte pendant bcrypt.
  const hashedAdminPassword = await bcrypt.hash(data.adminPassword, 10);

  const preparedMembers = await Promise.all(
    (data.additionalMembers ?? []).map(async (member) => {
      const password = this.generateTempPassword();
      const hashedPassword = await bcrypt.hash(password, 10);

      return {
        ...member,
        password,
        hashedPassword,
      };
    }),
  );

  // Toutes les écritures critiques sont effectuées dans une seule transaction.
  const result = await this.prisma.$transaction(async (tx) => {
    const organization = await tx.organization.create({
      data: {
        name: data.organizationName,
        licenseType: data.licenseType,
        isInternal: false,
        referralCode: newOrganizationReferralCode,
      },
    });

    // Enregistrer la recommandation si l'organisation a été référée
if (
  referrerOrganization?.referralCode &&
  referralFirstTouchAt &&
  referralExpiresAt
) {
  await tx.referral.create({
    data: {
      referrerOrganizationId: referrerOrganization.id,
      referredOrganizationId: organization.id,
      referralCode: referrerOrganization.referralCode,
      source: data.referralSource ?? 'CODE',
      status: 'REGISTERED',
      firstTouchAt: referralFirstTouchAt,
      expiresAt: referralExpiresAt,
      registeredAt: new Date(),
      prospectCompanyName: data.organizationName,
      prospectFirstName: data.adminFirstName,
      prospectLastName: data.adminLastName,
      prospectEmail: data.adminEmail,
    },
  });
}

    // Créer l'administrateur principal
    const adminUser = await tx.user.create({
      data: {
        email: data.adminEmail,
        password: hashedAdminPassword,
        firstName: data.adminFirstName,
        lastName: data.adminLastName,
        role: 'ADMIN',
        organizationId: organization.id,
        title: data.adminTitle,
        province: data.province,
      },
    });

    await this.adminAudit.record(tx, {
      actorUserId: actor.userId,
      action: 'ORGANIZATION_CREATED',
      targetType: 'Organization',
      targetId: organization.id,
      targetLabel: organization.name,
      organizationId: organization.id,
      afterData: {
        name: organization.name,
        licenseType: organization.licenseType,
        isActive: organization.isActive,
        adminUserId: adminUser.id,
      },
    });

    // Créer les membres additionnels
    const createdMembers: { id: string; email: string }[] = [];

    for (const member of preparedMembers) {
      const memberUser = await tx.user.create({
        data: {
          email: member.email,
          password: member.hashedPassword,
          firstName: member.firstName,
          lastName: member.lastName,
          role: member.role as any,
          organizationId: organization.id,
        },
      });

      createdMembers.push({
        id: memberUser.id,
        email: memberUser.email,
      });
    }

    return {
      organization,
      adminUser,
      createdMembers,
    };
  });

  // Les courriels sont envoyés APRÈS le commit.
  // Un problème Brevo ne doit jamais annuler les écritures en base.
  await this.sendInvitationEmail({
    organizationId: result.organization.id,
    email: data.adminEmail,
    firstName: data.adminFirstName,
    lastName: data.adminLastName,
    organizationName: data.organizationName,
    password: data.adminPassword,
    role: 'ADMIN',
  });

  for (const member of preparedMembers) {
    await this.sendInvitationEmail({
      organizationId: result.organization.id,
      email: member.email,
      firstName: member.firstName,
      lastName: member.lastName,
      organizationName: data.organizationName,
      password: member.password,
      role: member.role,
    });
  }

  return {
    organization: result.organization,
    adminUser: {
      id: result.adminUser.id,
      email: result.adminUser.email,
    },
    membersCreated: result.createdMembers.length,
  };
}

private async generateUniqueReferralCode(): Promise<string> {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  for (let attempt = 0; attempt < 10; attempt++) {
    let suffix = '';

    for (let i = 0; i < 6; i++) {
      suffix += chars[randomInt(0, chars.length)];
    }

    const referralCode = `CR-${suffix}`;

    const existing = await this.prisma.organization.findUnique({
      where: { referralCode },
      select: { id: true },
    });

    if (!existing) {
      return referralCode;
    }
  }

  throw new Error(
    'Impossible de générer un code de recommandation unique après plusieurs tentatives.',
  );
}

  private generateTempPassword(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#';
    return Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  }

  private async sendInvitationEmail(data: {
    organizationId: string;
    email: string;
    firstName: string;
    lastName: string;
    organizationName: string;
    password: string;
    role: string;
  }) {
    try {
      const demoDecision = await this.demoCommunicationPolicy.evaluate({
        organizationId: data.organizationId,
        channel: DemoCommunicationChannel.INVITATION,
        operation: 'ORGANIZATION_USER_INVITATION',
        recipient: data.email,
        payload: {
          role: data.role,
          template: 'ORGANIZATION_USER_INVITATION',
        },
      });
      if (demoDecision.disposition !== 'LIVE') return;
      const roleLabel = data.role === 'ADMIN' ? 'Administrateur' : 'Conseiller';
      await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': process.env.BREVO_API_KEY || '',
        },
        body: JSON.stringify({
          sender: { name: 'CORO', email: 'info@getcoro.io' },
          to: [{ email: data.email, name: `${data.firstName} ${data.lastName}` }],
          subject: `Bienvenue dans CORO — Vos identifiants de connexion`,
          htmlContent: `
            <div style="font-family:-apple-system,sans-serif;max-width:600px;margin:0 auto;">
              <div style="background:#2C3E50;padding:24px;border-radius:8px 8px 0 0;">
                <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#C0392B;">RO</span></span>
              </div>
              <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
                <h2 style="color:#2C3E50;margin:0 0 8px;">Bienvenue, ${data.firstName} !</h2>
                <p style="color:#6C757D;margin:0 0 24px;">Votre compte CORO a été créé pour l'organisation <strong>${data.organizationName}</strong>. Vous avez le rôle de <strong>${roleLabel}</strong>.</p>
                <div style="background:#F8F9FA;border-radius:8px;padding:20px;margin:0 0 24px;">
                  <p style="margin:0 0 8px;font-size:14px;color:#6C757D;">Vos identifiants de connexion :</p>
                  <p style="margin:0 0 4px;font-size:15px;color:#2C3E50;"><strong>Courriel :</strong> ${data.email}</p>
                  <p style="margin:0;font-size:15px;color:#2C3E50;"><strong>Mot de passe temporaire :</strong> <span style="font-family:monospace;background:#E9ECEF;padding:2px 8px;border-radius:4px;">${data.password}</span></p>
                </div>
                <a href="https://app.getcoro.io/login" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700;font-size:15px;">
                  Se connecter à CORO →
                </a>
                <p style="color:#ADB5BD;font-size:13px;margin:24px 0 0;">Veuillez changer votre mot de passe lors de votre première connexion.</p>
              </div>
            </div>
          `,
        }),
      });
    } catch (e) {
      console.error('Erreur envoi invitation:', e);
    }
  }

  async updateLicense(id: string, licenseType: string, actor: any, rawReason?: string) {
    const reason = this.adminAudit.normalizeReason(rawReason, true);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.organization.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, licenseType: true, isActive: true } });
      const updated = await tx.organization.update({ where: { id }, data: { licenseType } });
      await this.adminAudit.record(tx, { actorUserId: actor.userId, action: 'ORGANIZATION_LICENSE_CHANGED', targetType: 'Organization', targetId: id, targetLabel: current.name, organizationId: id, reason, beforeData: { licenseType: current.licenseType }, afterData: { licenseType } });
      return updated;
    });
  }

  async toggleActive(id: string, isActive: boolean, actor: any, rawReason?: string) {
    const reason = this.adminAudit.normalizeReason(rawReason, !isActive);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.organization.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, licenseType: true, isActive: true } });
      const updated = await tx.organization.update({ where: { id }, data: { isActive } });
      await this.adminAudit.record(tx, { actorUserId: actor.userId, action: isActive ? 'ORGANIZATION_ENABLED' : 'ORGANIZATION_DISABLED', targetType: 'Organization', targetId: id, targetLabel: current.name, organizationId: id, reason, beforeData: { active: current.isActive }, afterData: { active: isActive } });
      return updated;
    });
  }

  async findAllProjectsGlobal() {
    // Vue de supervision : métadonnées seulement (jamais configData ni le contenu des documents).
    return this.prisma.project.findMany({
      where: { isActive: true },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        name: true,
        documentType: true,
        status: true,
        year: true,
        progress: true,
        createdAt: true,
        updatedAt: true,
        approvedAt: true,
        organization: { select: { id: true, name: true, isInternal: true } },
        client: { select: { id: true, name: true } },
        building: { select: { id: true, name: true, city: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        mandate: { select: { dateLimite: true } },
      },
    });
  }

    async getHealthScores() {
    const organizations = await this.prisma.organization.findMany({
      where: { isActive: true, isInternal: false },
      include: {
        users: { select: { id: true, firstName: true, lastName: true, email: true, role: true, createdAt: true } },
        projects: {
          where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
          select: { id: true, status: true, updatedAt: true },
        },
        _count: { select: { users: true, projects: true, clients: true, buildings: true } },
      },
    });

    const allProjects = await this.prisma.project.findMany({
      where: { organization: { isInternal: false } },
      select: { organizationId: true, status: true, updatedAt: true, officialPdfFr: true },
    });

    return organizations.map(org => {
      const orgProjects = allProjects.filter(p => p.organizationId === org.id);
      const recentProjects = org.projects;
      const signedProjects = orgProjects.filter(p => p.officialPdfFr !== null);
      const totalProjects = orgProjects.length;

      // Calcul du score sur 100
      let score = 0;

      // Critère 1 — Projets créés dans les 30 derniers jours (max 30 pts)
      const recentCount = recentProjects.length;
      score += Math.min(recentCount * 10, 30);

      // Critère 2 — Documents signés (max 30 pts)
      const signedRatio = totalProjects > 0 ? signedProjects.length / totalProjects : 0;
      score += Math.round(signedRatio * 30);

      // Critère 3 — Membres actifs (max 20 pts)
      const memberCount = org._count.users;
      score += Math.min(memberCount * 5, 20);

      // Critère 4 — Clients et bâtiments configurés (max 20 pts)
      score += Math.min(org._count.clients * 5, 10);
      score += Math.min(org._count.buildings * 5, 10);

      score = Math.min(score, 100);

      const level = score >= 80 ? 'ACTIF' : score >= 50 ? 'MODERE' : 'A_RISQUE';

      return {
        id: org.id,
        name: org.name,
        licenseType: org.licenseType,
        score,
        level,
        metrics: {
          recentProjects: recentCount,
          totalProjects,
          signedProjects: signedProjects.length,
          members: memberCount,
          clients: org._count.clients,
          buildings: org._count.buildings,
        },
        users: org.users,
      };
    }).sort((a, b) => a.score - b.score); // Les plus à risque en premier
  }

  async getMapOverview() {
    const organizations = await this.prisma.organization.findMany({
      where: { isActive: true },
      include: {
        _count: { select: { users: true, projects: true, clients: true, buildings: true } },
        buildings: {
          where: {
            isActive: true,
            latitude: { not: null },
            longitude: { not: null },
          },
          select: {
            id: true,
            name: true,
            city: true,
            province: true,
            latitude: true,
            longitude: true,
            projects: {
              select: { status: true, documentType: true, updatedAt: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return organizations.map(org => {
      const buildings = org.buildings;
      const withCoords = buildings.filter(b => b.latitude && b.longitude);

      // Centroïde de l'organisation
      const latitude = withCoords.length > 0
        ? withCoords.reduce((s, b) => s + (b.latitude as number), 0) / withCoords.length
        : null;
      const longitude = withCoords.length > 0
        ? withCoords.reduce((s, b) => s + (b.longitude as number), 0) / withCoords.length
        : null;

      // Statut global de l'organisation
      const allProjects = buildings.flatMap(b => b.projects);
      const totalProjects = allProjects.length;
      const validatedProjects = allProjects.filter(p => p.status === 'VALIDATED').length;
      const inProgressProjects = allProjects.filter(p => ['DRAFT', 'IN_PROGRESS', 'REVIEW'].includes(p.status)).length;

      // Ville principale (la plus fréquente)
      const cities = buildings.map(b => b.city).filter(Boolean);
      const cityCount = cities.reduce((acc: any, c) => { acc[c!] = (acc[c!] || 0) + 1; return acc; }, {});
      const mainCity = Object.keys(cityCount).sort((a, b) => cityCount[b] - cityCount[a])[0] || null;

      // Licence
      const licenseColor: Record<string, string> = {
        ESSAI_GRATUIT: '#F39C12',
        STANDARD: '#2980B9',
        ENTREPRISE: '#27AE60',
      };

      return {
        id: org.id,
        name: org.name,
        licenseType: org.licenseType,
        licenseColor: licenseColor[org.licenseType] || '#ADB5BD',
        isInternal: org.isInternal,
        latitude,
        longitude,
        mainCity,
        metrics: {
          users: org._count.users,
          clients: org._count.clients,
          buildings: org._count.buildings,
          projects: totalProjects,
          validated: validatedProjects,
          inProgress: inProgressProjects,
        },
        // Chaque bâtiment avec sa santé documentaire (la carte affiche les
        // bâtiments, pas un centroïde trompeur entre deux villes).
        buildings: withCoords.map(b => {
          const total = b.projects.length;
          const validated = b.projects.filter(p => p.status === 'VALIDATED').length;
          const inProgress = b.projects.filter(p => ['DRAFT', 'IN_PROGRESS', 'REVIEW'].includes(p.status)).length;
          const health =
            total === 0 ? 'NONE'
            : validated === total ? 'VALIDATED'
            : inProgress > 0 ? 'IN_PROGRESS'
            : 'TO_RENEW';
          return {
            id: b.id,
            name: b.name,
            city: b.city,
            latitude: b.latitude,
            longitude: b.longitude,
            projects: total,
            health,
          };
        }),
      };
    });
  }
}
