/** Particularités de la page hôte et du navigateur, réunies ici pour ne pas les disperser. */
/** Page ouverte dans claude.ai : caméra et micro y sont soumis à une autorisation propre à la page */
const hosted = () => typeof window !== 'undefined' && 'claude' in window;
export const refusal = (device: 'Micro' | 'Caméra', fallback: string) => hosted()
  ? `${device} indisponible. Si vous venez de l'autoriser, réessayez une fois la page rechargée. L'app Claude ne le permet pas : ouvrez la page dans Safari ou Chrome.`
  : fallback;
/** Safari et tout navigateur d'iPad ou d'iPhone. Ouvrir le micro deux fois y coupe la reconnaissance vocale. */
export const isWebKit = () => typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent);
