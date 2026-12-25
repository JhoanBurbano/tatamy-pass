/** Imagen para compartir el enlace de inscripción (1200 × 630). Sin datos del evento en vivo: no toca la base. */
import { ImageResponse } from 'next/og';

export const alt = 'Tatami Pass · Inscripción en línea';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: 'linear-gradient(135deg, #0F2A6B 0%, #1E40AF 100%)', color: '#fff', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ width: 84, height: 84, borderRadius: 20, background: '#fff', color: '#0F2A6B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 40, fontWeight: 800 }}>TP</div>
          <div style={{ fontSize: 40, fontWeight: 700 }}>Tatami Pass</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.05 }}>Inscríbete en línea</div>
          <div style={{ fontSize: 32, opacity: 0.85 }}>Recibe tu credencial con QR firmado y preséntala en la puerta del evento.</div>
        </div>
        <div style={{ height: 10, width: 260, borderRadius: 5, background: 'linear-gradient(90deg, #A3E635, #22D3EE)' }} />
      </div>
    ),
    size
  );
}
