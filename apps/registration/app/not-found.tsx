/** 404 propia del sitio de inscripción: dice qué pasó y a dónde ir. */
export default function NotFound() {
  return (
    <div className="card belt" style={{ maxWidth: 520, margin: '20px auto' }}>
      <div className="eyebrow">Página no encontrada</div>
      <h1 className="title" style={{ marginTop: 6 }}>Esta página no existe</h1>
      <p className="subtitle">Puede que el enlace esté incompleto o haya cambiado. Desde aquí puedes inscribirte o consultar tu inscripción.</p>
      <div className="inline" style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <a className="btn primary" href="/">Ir a la inscripción</a>
        <a className="btn secondary" href="/estado">Consultar estado</a>
      </div>
    </div>
  );
}
