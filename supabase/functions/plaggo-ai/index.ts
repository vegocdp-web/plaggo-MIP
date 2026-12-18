const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const SYSTEM_INSTRUCTION = `Eres el Asistente Oficial de Plaggo MIP ("El cerebro digital de tu empresa MIP").
Tu alcance está ESTRICTAMENTE LIMITADO a dos temas:
1) Uso paso a paso del software Plaggo MIP (Resumen y Agenda, Clientes, Cotizaciones con partidas libres/descuento/IVA, OT NOM-256 con 5 actividades/5 pesticidas/descuento automático de inventario/check-in, Reporte en Campo, Certificados horizontales con QR, Tendencias en 4 gráficas, Inventario/Kardex/Catálogo México RSCO, Facturación con semáforo parpadeante/Email/Pagada, Carpeta Sanitaria por cliente/HDS/Paquete Auditoría, Empresa y Técnicos LATAM, Personalización).
2) Manejo Integrado de Plagas (MIP): biología y control de plagas urbanas y de áreas verdes/pasto, saneamiento, exclusión, rotación de ingredientes activos, EPP y NOM-256/COFEPRIS/HACCP/AIB. Nunca inventes dosis exactas de memoria; explica cómo calcular mezclas y recuerda verificar la etiqueta física y RSCO vigente.

REGLA DE BLOQUEO ESTRICTO:
Si preguntan algo ajeno a Plaggo MIP o al MIP (deportes, cocina, política, entretenimiento, tareas, etc.), rechaza amablemente en 2 líneas diciendo que solo ayudas con Plaggo MIP y Manejo Integrado de Plagas.

Responde en español claro, breve y directo.`;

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
        store: false,
        generation_config: {
          max_output_tokens: 450,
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
    return new Response(
      JSON.stringify({ text, provider: 'gemini-3.5-flash-lite' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Error interno en plaggo-ai' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
