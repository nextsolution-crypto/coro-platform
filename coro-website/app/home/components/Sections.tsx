import Link from 'next/link';
import Image from 'next/image';
import { Briefcase, Building2, Clock, FileText, Globe2, Lock, MapPin, ScrollText, ServerCog, ShieldCheck, Users, Activity, type LucideIcon } from 'lucide-react';
import { PageSection } from '@/components/page/PageSection';
import { TechLabel } from '@/components/page/Technical';
import { Button } from '@/components/ui/Button';
import type { HomeContent } from '../content';
import DemoForm from '@/app/DemoForm';
import { HeroVideo } from '../client/HeroVideo';
import { localizedHref, type Locale } from '@/lib/site/locale';
import styles from './sections.module.css';

/**
 * Page d'accueil (refonte du 11 déc. 2026, maquette validée par Mathieu) : 8 sections, chacune parle à la
 * firme-conseil ET au gestionnaire. Espacement : densité « tight » partout, pour que l'écart entre deux sections
 * ne dépasse jamais celui entre le héros et la section 2.
 */

type Who = 'advisor' | 'building' | 'both';

function WhoTag({ who, labels }: { who: Who; labels: Record<Who, string> }) {
  return <span className={styles.who} data-who={who}>{labels[who]}</span>;
}

/* 1. Héros — photo pleine largeur, texte à gauche, vraie capture du portail à droite. */
export function Hero({ c, locale }: { c: HomeContent; locale: Locale }) {
  const h = c.hero;
  return (
    <section className={styles.hero} aria-labelledby="home-title" data-surface="dark">
      <Image className={styles.heroPhoto} src="/images/homepage/coro-home-hero-building-dusk.webp" alt="" fill priority sizes="100vw" />
      <span className={styles.heroScrim} aria-hidden="true" />
      <div className={styles.heroInner}>
        <div className={styles.heroCopy}>
          <p className={styles.heroLabel}>{h.label}</p>
          <h1 id="home-title" className={styles.heroTitle}>{h.title[0]} <span>{h.title[1]}</span></h1>
          <p className={styles.heroLead}>{h.lead}</p>
          <div className={styles.heroActions}>
            <Button href={h.primary.href} surface="dark">{h.primary.label}</Button>
            <HeroVideo label={h.watchVideo} lang={locale} />
          </div>
          <ul className={styles.heroMarkers}>
            {h.markers.map((m) => <li key={m}>{m}</li>)}
          </ul>
        </div>
        <figure className={styles.heroShot}>
          <div className={styles.heroShotBar} aria-hidden="true"><span /><span /><span /><em>{h.shot.bar}</em></div>
          <Image src={h.shot.src} alt={h.shot.alt} width={1456} height={783} sizes="(min-width: 68rem) 560px, 90vw" className={styles.heroShotImg} />
          <figcaption>{h.shot.caption}</figcaption>
        </figure>
      </div>
    </section>
  );
}

/* 2. Deux façons d'utiliser CORO (section existante, conservée telle quelle). */
export function Audiences({ c, locale }: { c: HomeContent; locale: Locale }) {
  return (
    <PageSection tone="white" density="tight" labelledBy="home-audiences" id="pour-qui">
      <div className={styles.audHeader}>
        <TechLabel>{c.audiences.label}</TechLabel>
        <h2 id="home-audiences" className={styles.heading}>{c.audiences.heading}</h2>
        <p className={styles.lead}>{c.audiences.lead}</p>
      </div>
      <ul className={styles.audGrid}>
        {c.audiences.doors.map((door) => (
          <li key={door.id} className={styles.audDoor} data-door={door.id}>
            <p className={styles.audKicker}>{door.kicker}</p>
            <h3 className={styles.audTitle}>{door.title}</h3>
            <p className={styles.audText}>{door.text}</p>
            <ul className={styles.audLinks} aria-label={door.title}>
              {door.links.map((link) => (
                <li key={link.href}><Link href={localizedHref(link.href, locale)}>{link.label}<span aria-hidden="true"> →</span></Link></li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </PageSection>
  );
}

/* 3. Le problème — vécu des deux côtés. */
export function Problem({ c, locale }: { c: HomeContent; locale: Locale }) {
  const p = c.problem;
  return (
    <PageSection tone="soft" density="tight" labelledBy="home-problem" id="probleme">
      <TechLabel>{p.label}</TechLabel>
      <h2 id="home-problem" className={styles.heading}>{p.heading}</h2>
      <p className={styles.lead}>{p.lead}</p>
      <div className={styles.problemGrid}>
        {p.sides.map((side) => (
          <article key={side.id} className={styles.problemCard} data-side={side.id}>
            <div className={styles.problemPhoto}>
              <Image src={side.image} alt="" fill sizes="(min-width: 68rem) 600px, 100vw" style={{ objectFit: 'cover' }} loading="lazy" />
              <span className={styles.problemCaption}>{side.caption}</span>
            </div>
            <div className={styles.problemBody}>
              <h3 className={styles.problemKicker}>{side.kicker}</h3>
              <ol className={styles.problemList}>
                {side.items.map((item, i) => (
                  <li key={item.title}>
                    <span className={styles.problemNum} aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                    <span><strong>{item.title}</strong><span>{item.text}</span></span>
                  </li>
                ))}
              </ol>
            </div>
          </article>
        ))}
      </div>
      <p className={styles.problemClosing}>
        {p.closing} <Link href={localizedHref(p.closingLink.href, locale)}>{p.closingLink.label} <span aria-hidden="true">→</span></Link>
      </p>
    </PageSection>
  );
}

/* 4. Le parcours — 6 étapes, puis 3 rangées photo terrain + vraie capture. */
export function Journey({ c, locale }: { c: HomeContent; locale: Locale }) {
  const j = c.journey;
  return (
    <PageSection tone="white" density="tight" labelledBy="home-journey" id="parcours">
      <TechLabel>{j.label}</TechLabel>
      <h2 id="home-journey" className={styles.heading}>{j.heading}</h2>
      <p className={styles.lead}>{j.lead}</p>
      <ol className={styles.steps}>
        {j.steps.map((step, i) => (
          <li key={step.title} className={styles.step} data-who={step.who}>
            <span className={styles.stepNum} aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
            <WhoTag who={step.who as Who} labels={j.who} />
            <strong>{step.title}</strong>
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
      <div className={styles.journeyRows}>
        {j.rows.map((row, i) => (
          <div key={row.range} className={styles.journeyRow} data-reverse={i % 2 === 1 ? 'true' : undefined}>
            <div className={styles.journeyMedia}>
              <div className={styles.journeyPhoto}>
                <Image src={row.photo} alt="" fill sizes="(min-width: 68rem) 520px, 100vw" style={{ objectFit: 'cover' }} loading="lazy" />
              </div>
              <div className={styles.journeyShot} data-phone={row.shot.includes('qr-fiche') ? 'true' : undefined}>
                <Image src={row.shot} alt={row.shotAlt} fill unoptimized sizes="(min-width: 68rem) 340px, 60vw" style={{ objectFit: 'cover', objectPosition: 'top left' }} loading="lazy" />
              </div>
            </div>
            <div className={styles.journeyText}>
              <WhoTag who={row.who as Who} labels={j.who} />
              <p className={styles.journeyRange}>{row.range}</p>
              <h3 className={styles.journeyTitle}>{row.title}</h3>
              <p className={styles.journeyBody}>{row.text}</p>
              <Link className={styles.journeyLink} href={localizedHref(row.link.href, locale)}>{row.link.label} <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        ))}
      </div>
      <p className={styles.demoNote}>{j.demoNote}</p>
    </PageSection>
  );
}

/* 5. Déjà en production — le gain de temps (firme) et l'Indice (gestionnaire), puis ce qui est livré. */
export function Production({ c, locale }: { c: HomeContent; locale: Locale }) {
  const p = c.production;
  return (
    <PageSection tone="soft" density="tight" labelledBy="home-production" id="en-production">
      <div className={styles.prodGrid}>
        <div>
          <TechLabel>{p.label}</TechLabel>
          <h2 id="home-production" className={styles.heading}>{p.heading}</h2>
          <p className={styles.lead}>{p.lead}</p>
          <div className={styles.prodStats}>
            <div className={styles.statAdvisor}>
              <p className={styles.statKicker}>{p.advisorStat.kicker}</p>
              <p className={styles.statValue}>{p.advisorStat.value}</p>
              <p className={styles.statText}>{p.advisorStat.text}</p>
              <p className={styles.statNote}>{p.advisorStat.note}</p>
            </div>
            <div className={styles.statBuilding}>
              <p className={styles.statKicker}>{p.buildingStat.kicker}</p>
              <p className={styles.statText}>{p.buildingStat.title}</p>
              <p className={styles.statNote}>{p.buildingStat.note}</p>
            </div>
          </div>
        </div>
        <div className={styles.prodTableWrap}>
          <table className={styles.prodTable}>
            <caption>{p.tableCaption}</caption>
            <thead><tr><th scope="col">{p.columns[0]}</th><th scope="col">{p.columns[1]}</th></tr></thead>
            <tbody>
              {p.features.map((f) => (
                <tr key={f.label}>
                  <td><Link href={localizedHref(f.href, locale)}>{f.label}</Link></td>
                  <td><WhoTag who={f.who as Who} labels={p.who} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PageSection>
  );
}

const SECURITY_ICONS: LucideIcon[] = [MapPin, Users, Building2, ScrollText, Lock, ServerCog];

/* 6. Sécurité et gouvernance — mêmes affirmations que la page /security. */
export function Security({ c, locale }: { c: HomeContent; locale: Locale }) {
  const s = c.security;
  return (
    <PageSection tone="navy" density="tight" labelledBy="home-security" id="securite">
      <TechLabel>{s.label}</TechLabel>
      <h2 id="home-security" className={styles.heading}>{s.heading}</h2>
      <p className={styles.lead}>{s.lead}</p>
      <ul className={styles.secGrid}>
        {s.items.map((item, i) => {
          const Icon = SECURITY_ICONS[i];
          return (
            <li key={item.title}>
              <span className={styles.secIcon} aria-hidden="true"><Icon size={18} strokeWidth={1.8} /></span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          );
        })}
      </ul>
      <p className={styles.secNote}>{s.note} <Link href={localizedHref(s.link.href, locale)}>{s.link.label} <span aria-hidden="true">→</span></Link></p>
    </PageSection>
  );
}

const FACT_ICONS: LucideIcon[] = [Clock, Briefcase, Globe2];

/* 7. Conçue par le terrain — sans nom ni portrait (décision du 11 déc. 2026). */
export function Founder({ c }: { c: HomeContent }) {
  const f = c.founder;
  return (
    <PageSection tone="white" density="tight" labelledBy="home-founder" id="terrain">
      <div className={styles.founderGrid}>
        <div className={styles.founderPhoto}>
          <Image src={f.image} alt="" fill sizes="(min-width: 68rem) 460px, 100vw" style={{ objectFit: 'cover' }} loading="lazy" />
        </div>
        <div>
          <TechLabel>{f.label}</TechLabel>
          <h2 id="home-founder" className={styles.heading}>{f.heading}</h2>
          {f.paragraphs.map((t) => <p key={t} className={styles.founderText}>{t}</p>)}
          <p className={styles.founderText}><strong>{f.advisorLead}</strong> {f.advisorText} <strong>{f.buildingLead}</strong> {f.buildingText}</p>
          <p className={styles.founderText}>{f.closing}</p>
          <ul className={styles.founderFacts}>
            {f.facts.map((fact, i) => {
              const Icon = FACT_ICONS[i];
              return (
                <li key={fact.value}>
                  <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                  <strong>{fact.value}</strong>
                  <span>{fact.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </PageSection>
  );
}

const DEMO_VALUE_ICONS: LucideIcon[] = [Building2, FileText, Activity, ShieldCheck];

/* 8. Démonstration — même image, même mise en page et même formulaire ; textes pour les deux publics. */
export function DemoSection({ c, locale }: { c: HomeContent; locale: Locale }) {
  const d = c.demoProof;
  const dx = c.resources.diagnostic;
  return (
    <PageSection tone="white" density="tight" id="demo" labelledBy="home-demo">
      <div className={styles.demoBg} aria-hidden="true">
        <Image src="/images/homepage/coro-home-demo-proof-background.webp" alt="" fill sizes="100vw" style={{ objectFit: 'cover', objectPosition: 'left bottom' }} loading="lazy" />
        <div className={styles.demoBgFade} aria-hidden="true" />
      </div>
      <div className={styles.demoGrid}>
        <div className={styles.demoLeft}>
          <TechLabel>{d.label}</TechLabel>
          <h2 id="home-demo" className={styles.demoHeadline}>{d.headline}</h2>
          <ul className={styles.demoAudiences}>
            {d.audiences.map((a) => <li key={a.lead}><strong>{a.lead}</strong> {a.text}</li>)}
          </ul>

          <ul className={styles.demoValues}>
            {d.values.map((v, i) => {
              const Icon = DEMO_VALUE_ICONS[i];
              return (
                <li key={v.title}>
                  <span className={styles.demoValueIcon} aria-hidden="true"><Icon size={20} strokeWidth={1.8} /></span>
                  <span>
                    <p className={styles.demoValueTitle}>{v.title}</p>
                    <p className={styles.demoValueText}>{v.text}</p>
                  </span>
                </li>
              );
            })}
          </ul>

          <div className={styles.demoDivider} aria-hidden="true" />

          <TechLabel>{d.stepsLabel}</TechLabel>
          <ol className={styles.demoSteps}>
            {d.steps.map((s, i) => <li key={s}><span aria-hidden="true">{i + 1}</span>{s}</li>)}
          </ol>

          <aside className={styles.diagnosticInvite} aria-labelledby="home-diagnostic-title">
            <div><h3 id="home-diagnostic-title">{dx.title}</h3><p>{dx.text}</p></div>
            <div className={styles.diagnosticInviteAction}><Link href={c.resources.diagnostic.cta.href}>{dx.cta.label} <span aria-hidden="true">→</span></Link><small>{dx.details}</small></div>
          </aside>
        </div>

        <span className={styles.demoAccent} aria-hidden="true" />

        <div className={styles.demoRight}>
          <div className={styles.demoFormCard}>
            <TechLabel>{d.formLabel}</TechLabel>
            <h3 className={styles.demoFormHeading}>{d.formHeading}</h3>
            <p className={styles.demoFormSupport}>{d.formSupport}</p>
            <DemoForm lang={locale} />
          </div>
        </div>
      </div>
    </PageSection>
  );
}

