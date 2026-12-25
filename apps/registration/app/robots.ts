/** robots.txt: se indexa solo la inscripción y el aviso de privacidad; el panel y los datos de cada persona no. */
import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: ['/', '/privacidad'], disallow: ['/panel', '/api', '/estado/', '/credencial', '/confirmar', '/import'] }] };
}
