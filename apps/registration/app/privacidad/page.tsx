/**
 * Aviso de privacidad público (Ley 1581 de 2012). El texto lo define la coordinación en
 * Panel › Evento (`form.privacyNotice`); esta página solo lo publica con un enlace estable
 * para el pie y el formulario, y resume lo que el sistema hace con los datos.
 */
import type { Metadata } from 'next';
import { eventConfig } from '@/lib/config';
import { getRepos } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Aviso de privacidad · Tatami Pass', description: 'Cómo se tratan tus datos en la inscripción y la acreditación del evento.' };

export default async function PrivacidadPage() {
  const { config, form } = await eventConfig(await getRepos());
  return (
    <div className="card belt" style={{ maxWidth: 720, margin: '20px auto' }}>
      <div className="eyebrow">{config.name}</div>
      <h1 className="title" style={{ marginTop: 6 }}>Aviso de privacidad</h1>
      {form.privacyNotice
        ? <p style={{ whiteSpace: 'pre-wrap' }} data-testid="privacy-notice">{form.privacyNotice}</p>
        : <p className="muted">La coordinación del evento aún no ha publicado el aviso. Escríbele antes de inscribirte si tienes dudas sobre tus datos.</p>}
      <h2 className="subtitle" style={{ marginTop: 20, fontWeight: 700 }}>Lo que hace el sistema con tus datos</h2>
      <ul className="small" style={{ lineHeight: 1.6 }}>
        <li>Se usan solo para acreditarte y controlar el acceso al evento.</li>
        <li>El documento, la fecha de nacimiento y los datos del acudiente se guardan cifrados.</li>
        <li>El código QR de tu credencial no lleva datos personales: solo un identificador firmado.</li>
        <li>Según tu rol, la credencial impresa puede mostrar tu documento completo, solo los últimos dígitos (****1234) o no mostrarlo; la organización lo decide.</li>
        <li>Los datos personales se borran 90 días después del evento.</li>
      </ul>
      <p className="small muted" style={{ marginTop: 16 }}><a href="/">Volver a la inscripción</a></p>
    </div>
  );
}
