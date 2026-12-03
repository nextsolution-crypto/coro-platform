// Adresse réelle des visiteurs derrière Cloudflare, puis Nginx (hôte) et docker-proxy.
//
// Sans ce réglage, Express voit l'adresse du dernier relais : toutes les limites
// de débit (connexion, MFA, codes Population, assistant public) deviennent communes
// et les preuves de signature enregistrent l'adresse d'un serveur Cloudflare.
//
// Sont crus : les sauts locaux (boucle locale, réseaux privés Docker) et les
// plages publiées par Cloudflare (https://www.cloudflare.com/ips, mise à jour du
// 28 sept. 2023). Une adresse fournie par le client dans X-Forwarded-For, à gauche
// de celle ajoutée par Cloudflare, n'est jamais retenue ; un appel qui contourne
// Cloudflare ne peut pas non plus imposer son adresse.
export const CLOUDFLARE_IPV4 = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
] as const;

export const CLOUDFLARE_IPV6 = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
] as const;

export const TRUSTED_PROXY_SUBNETS = [
  'loopback',
  'uniquelocal',
  ...CLOUDFLARE_IPV4,
  ...CLOUDFLARE_IPV6,
] as const;

export function configureTrustedProxies(expressApp: {
  set: (setting: string, value: unknown) => unknown;
}) {
  expressApp.set('trust proxy', [...TRUSTED_PROXY_SUBNETS]);
}
