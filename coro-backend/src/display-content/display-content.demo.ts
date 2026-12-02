/**
 * Contenus fictifs de démonstration pour la rotation CORO Display.
 * Aucune marque réelle : annonceurs et messages inventés, tous marqués « DÉMO ».
 */
type DemoContent = {
  title: string;
  kind: 'COMMUNICATION' | 'SAFETY';
  sponsored: boolean;
  advertiserName: string | null;
  svg: string;
};

const W = 1920;
const H = 1080;
const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function frame(opts: {
  bg: string;
  accent: string;
  label: string;
  title: string;
  lines: string[];
  footer: string;
  icon: string;
  dark?: boolean;
}) {
  const ink = opts.dark ? '#FFFFFF' : '#2C3E50';
  const soft = opts.dark ? 'rgba(255,255,255,0.82)' : '#4A5A6A';
  const lines = opts.lines
    .map(
      (line, i) =>
        `<text x="160" y="${560 + i * 78}" font-size="46" fill="${soft}">${esc(line)}</text>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif">
  <rect width="${W}" height="${H}" fill="${opts.bg}"/>
  <rect x="0" y="0" width="28" height="${H}" fill="${opts.accent}"/>
  <rect x="160" y="150" rx="10" width="${opts.label.length * 22 + 60}" height="64" fill="${opts.accent}"/>
  <text x="190" y="194" font-size="34" font-weight="700" fill="#FFFFFF" letter-spacing="2">${esc(opts.label)}</text>
  <text x="160" y="370" font-size="104" font-weight="800" fill="${ink}">${esc(opts.title)}</text>
  ${lines}
  <g transform="translate(1440 300)">${opts.icon}</g>
  <rect x="1500" y="150" rx="10" width="260" height="64" fill="none" stroke="${ink}" stroke-width="3"/>
  <text x="1630" y="194" font-size="32" font-weight="700" fill="${ink}" text-anchor="middle">DÉMO</text>
  <text x="160" y="${H - 90}" font-size="30" fill="${soft}">${esc(opts.footer)}</text>
</svg>`;
}

const cupIcon = `<circle cx="160" cy="160" r="190" fill="rgba(255,255,255,0.12)"/><rect x="70" y="90" width="170" height="190" rx="24" fill="#FFFFFF"/><path d="M240 130 h40 a45 45 0 0 1 0 90 h-40" fill="none" stroke="#FFFFFF" stroke-width="22"/><path d="M110 40 q20 -30 0 -60 M160 40 q20 -30 0 -60 M210 40 q20 -30 0 -60" stroke="#FFFFFF" stroke-width="12" fill="none"/>`;
const bikeIcon = `<circle cx="160" cy="160" r="190" fill="#E8F6EF"/><circle cx="80" cy="220" r="70" fill="none" stroke="#1E8449" stroke-width="16"/><circle cx="250" cy="220" r="70" fill="none" stroke="#1E8449" stroke-width="16"/><path d="M80 220 L150 110 L250 220 M150 110 L190 110 M120 170 L210 170" stroke="#1E8449" stroke-width="16" fill="none" stroke-linecap="round"/>`;
const megaphoneIcon = `<circle cx="160" cy="160" r="190" fill="#EAF2F8"/><path d="M60 130 h60 l120 -70 v240 l-120 -70 h-60 z" fill="#2471A3"/><rect x="85" y="200" width="40" height="90" rx="10" fill="#2471A3"/>`;
const extinguisherIcon = `<circle cx="160" cy="160" r="190" fill="rgba(255,255,255,0.14)"/><rect x="100" y="90" width="120" height="230" rx="40" fill="#FFFFFF"/><rect x="130" y="40" width="60" height="55" rx="8" fill="#FFFFFF"/><path d="M190 60 h70 l20 30" stroke="#FFFFFF" stroke-width="14" fill="none"/>`;
const exitIcon = `<circle cx="160" cy="160" r="190" fill="rgba(255,255,255,0.14)"/><rect x="40" y="60" width="140" height="220" fill="none" stroke="#FFFFFF" stroke-width="14"/><circle cx="235" cy="95" r="26" fill="#FFFFFF"/><path d="M230 130 l-30 70 l50 30 l-20 70 M215 165 l55 15 M200 200 l-45 40" stroke="#FFFFFF" stroke-width="18" fill="none" stroke-linecap="round"/>`;
const elevatorIcon = `<circle cx="160" cy="160" r="190" fill="#FDEDEC"/><rect x="60" y="50" width="200" height="250" rx="12" fill="none" stroke="#C0392B" stroke-width="14"/><line x1="160" y1="50" x2="160" y2="300" stroke="#C0392B" stroke-width="10"/><line x1="20" y1="20" x2="300" y2="330" stroke="#C0392B" stroke-width="22"/>`;

export const DEMO_DISPLAY_CONTENTS: DemoContent[] = [
  {
    title: 'DÉMO — Café Boréal (annonce)',
    kind: 'COMMUNICATION',
    sponsored: true,
    advertiserName: 'Café Boréal (annonceur fictif)',
    svg: frame({
      bg: '#3E2723',
      accent: '#C0392B',
      label: 'ANNONCE',
      title: 'Café Boréal',
      lines: [
        'Votre café du hall, rez-de-chaussée.',
        '2 pour 1 sur les allongés, de 7 h à 9 h.',
        'Montrez votre carte d’accès à la caisse.',
      ],
      footer: 'Annonceur fictif — contenu de démonstration CORO Display',
      icon: cupIcon,
      dark: true,
    }),
  },
  {
    title: 'DÉMO — Vélo-Station Prémont (annonce)',
    kind: 'COMMUNICATION',
    sponsored: true,
    advertiserName: 'Vélo-Station (annonceur fictif)',
    svg: frame({
      bg: '#FFFFFF',
      accent: '#1E8449',
      label: 'ANNONCE',
      title: 'Vélo-Station',
      lines: [
        'Mise au point printanière : 49 $.',
        'Atelier au stationnement P2, niveau vélo.',
        'Rendez-vous en ligne, service en 24 h.',
      ],
      footer: 'Annonceur fictif — contenu de démonstration CORO Display',
      icon: bikeIcon,
    }),
  },
  {
    title: 'DÉMO — Communication de la gestion',
    kind: 'COMMUNICATION',
    sponsored: false,
    advertiserName: null,
    svg: frame({
      bg: '#F8F9FA',
      accent: '#2471A3',
      label: 'COMMUNICATION',
      title: 'Travaux au hall',
      lines: [
        'Le hall principal sera réaménagé du 12 au 16.',
        'Accès par l’entrée est pendant les travaux.',
        'Merci de votre compréhension. — La gestion',
      ],
      footer: 'Message fictif — contenu de démonstration CORO Display',
      icon: megaphoneIcon,
    }),
  },
  {
    title: 'DÉMO — Sensibilisation : extincteur',
    kind: 'SAFETY',
    sponsored: false,
    advertiserName: null,
    svg: frame({
      bg: '#C0392B',
      accent: '#922B21',
      label: 'SÉCURITÉ INCENDIE',
      title: 'Repérez l’extincteur',
      lines: [
        'Le plus proche est indiqué sur le plan affiché.',
        'Tirer, viser la base, presser, balayer.',
        'En cas de doute : évacuez et faites le 911.',
      ],
      footer: 'Sensibilisation fictive — contenu de démonstration CORO Display',
      icon: extinguisherIcon,
      dark: true,
    }),
  },
  {
    title: 'DÉMO — Sensibilisation : point de rassemblement',
    kind: 'SAFETY',
    sponsored: false,
    advertiserName: null,
    svg: frame({
      bg: '#1E8449',
      accent: '#145A32',
      label: 'ÉVACUATION',
      title: 'Point de rassemblement',
      lines: [
        'Au signal d’évacuation, sortez sans courir.',
        'Rejoignez le point de rassemblement du plan.',
        'Signalez-vous à votre responsable d’étage.',
      ],
      footer: 'Sensibilisation fictive — contenu de démonstration CORO Display',
      icon: exitIcon,
      dark: true,
    }),
  },
  {
    title: 'DÉMO — Sensibilisation : ascenseurs',
    kind: 'SAFETY',
    sponsored: false,
    advertiserName: null,
    svg: frame({
      bg: '#FFFFFF',
      accent: '#C0392B',
      label: 'ÉVACUATION',
      title: 'Jamais l’ascenseur',
      lines: [
        'En cas d’alarme, utilisez uniquement les escaliers.',
        'Fermez les portes derrière vous.',
        'Aidez les personnes à mobilité réduite à se signaler.',
      ],
      footer: 'Sensibilisation fictive — contenu de démonstration CORO Display',
      icon: elevatorIcon,
    }),
  },
];
