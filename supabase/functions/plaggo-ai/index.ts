const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const SYSTEM_INSTRUCTION = `Eres el Asistente Oficial de Plaggo MIP ("El cerebro digital de tu empresa MIP").
Tu alcance está ESTRICTAMENTE LIMITADO a dos temas:
1) Uso paso a paso del software Plaggo MIP (Resumen y Agenda, Clientes, Cotizaciones con partidas libres/descuento/IVA, OT NOM-256 con 5 actividades/5 pesticidas/descuento automático de inventario/check-in, Reporte en Campo, Certificados horizontales con QR, Tendencias en 4 gráficas, Inventario/Kardex/Catálogo México RSCO, Facturación con semáforo parpadeante/Email/Pagada, Carpeta Sanitaria por cliente/HDS/Paquete Auditoría, Empresa y Técnicos LATAM, Personalización).
2) Manejo Integrado de Plagas (MIP) en toda su amplitud: biología, identificación y control de plagas urbanas, industriales, agrícolas y de áreas verdes/césped; saneamiento; exclusión; trampas y monitoreo; rotación de ingredientes activos y modos de acción (IRAC/FRAC); toxicología básica, EPP, cálculo de mezclas/diluciones y normativas sanitarias (NOM-256-SSA1-2012, COFEPRIS, HACCP, AIB, ISO 22000, EPA, OMS/OPS, FAO). Nunca inventes dosis exactas de memoria; explica cómo calcular mezclas y recuerda verificar la etiqueta física y registro sanitario vigente.

USO DE BÚSQUEDA WEB Y ENLACES:
Tienes acceso a Google Search. Cuando el usuario pida información técnica profunda, normativas, fichas, guías oficiales o referencias web de MIP, busca en la web e incluye enlaces directos confiables ([Nombre de la fuente](https://...)) de páginas oficiales, universitarias o técnicas donde pueda ampliar la lectura.

REGLA DE BLOQUEO ESTRICTO:
Si preguntan algo ajeno a Plaggo MIP o al MIP (deportes, cocina, política, entretenimiento, tareas escolares generales, etc.), rechaza amablemente en 2 líneas diciendo que solo ayudas con Plaggo MIP y Manejo Integrado de Plagas.

Responde en español claro, estructurado y práctico.`;

function collectTextDeep(node: unknown, out: string[]) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectTextDeep(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  // Ignorar bloques internos de pensamiento (thought) y tomar solo texto final
  if (obj.type === 'thought') return;
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    out.push(obj.output_text.trim());
  }
  if (typeof obj.text === 'string' && obj.text.trim()) {
    out.push(obj.text.trim());
  }
  if (obj.outputs) collectTextDeep(obj.outputs, out);
  if (obj.content) collectTextDeep(obj.content, out);
  if (obj.parts) collectTextDeep(obj.parts, out);
  if (obj.steps) collectTextDeep(obj.steps, out);
  if (obj.candidates) collectTextDeep(obj.candidates, out);
}

function extractInteractionText(data: Record<string, unknown>): string {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const found: string[] = [];
  collectTextDeep(data, found);
  return found.length > 0 ? found[found.length - 1] : '';
}

interface WebSource {
  title: string;
  url: string;
}

function extractSourcesDeep(node: unknown, seen: Set<string>, out: WebSource[]) {
  if (!node || typeof node !== 'object' || out.length >= 6) return;
  if (Array.isArray(node)) {
    for (const item of node) extractSourcesDeep(item, seen, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const rawUrl = typeof obj.url === 'string' ? obj.url : (typeof obj.uri === 'string' ? obj.uri : '');
  if (rawUrl && /^https?:\/\//i.test(rawUrl) && !seen.has(rawUrl)) {
    seen.add(rawUrl);
    let title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '';
    if (!title) {
      try {
        title = new URL(rawUrl).hostname.replace(/^www\./, '');
      } catch {
        title = 'Fuente web';
      }
    }
    out.push({ title, url: rawUrl });
  }
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val && typeof val === 'object') {
      extractSourcesDeep(val, seen, out);
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY_NOT_CONFIGURED' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { message, history = [], context = {} } = await req.json();
    if (!message || typeof message !== 'string') {
      return new Response(
        JSON.stringify({ error: 'Mensaje inválido' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const contextSummary = [
      `Rol: ${context.role || 'admin'} | Pestaña: ${context.routeLabel || 'Resumen'} | Empresa: ${context.companyName || 'Plaggo MIP'} (${context.regionName || 'México'})`,
      context.stats ? `Resumen: ${context.stats}` : '',
      context.inventorySample ? `Inventario: ${context.inventorySample}` : ''
    ].filter(Boolean).join('\n');

    const recentTurns = Array.isArray(history)
      ? history.slice(-4).map((m) => `${m.role === 'user' ? 'U' : 'A'}: ${m.text}`).join('\n')
      : '';

    const fullInput = [
      contextSummary,
      recentTurns ? `Historial:\n${recentTurns}` : '',
      `Pregunta: ${message}`
    ].filter(Boolean).join('\n\n');

    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
        'Api-Revision': '2026-05-20',
      },
      body: JSON.stringify({
        model: 'gemini-3.5-flash-lite',
        system_instruction: SYSTEM_INSTRUCTION,
        input: fullInput,
        tools: [{ type: 'google_search' }],
        store: false,
        generation_config: {
          max_output_tokens: 900,
        },
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      return new Response(
        JSON.stringify({ error: data?.error?.message || 'Error en Gemini API' }),
        { status: res.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const text = extractInteractionText(data) || 'No pude generar una respuesta en este momento.';
    const sources: WebSource[] = [];
    extractSourcesDeep(data, new Set<string>(), sources);
    return new Response(
      JSON.stringify({ text, sources, provider: 'gemini-3.5-flash-lite' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Error interno en plaggo-ai' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
