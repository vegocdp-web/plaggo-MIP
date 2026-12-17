import { GoogleGenAI } from 'npm:@google/genai';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const SYSTEM_INSTRUCTION = `Eres el Asistente Oficial de Plaggo MIP ("El cerebro digital de tu empresa MIP").
Tu alcance está ESTRICTAMENTE LIMITADO a dos temas:
1) Uso paso a paso del software Plaggo MIP:
   - Módulos: Resumen y Agenda, Clientes (dirección, sucursales, croquis QR), Cotizaciones (partidas libres con precios variables, catálogo, descuento, IVA incluido/más IVA/exento, duplicar, aprobar -> pasa automático a Facturación, A OT), Órdenes de Trabajo NOM-256 (4 pestañas: General, hasta 5 actividades, hasta 5 pesticidas con lote/RSCO/descuento automático de inventario, hasta 5 dispositivos, check-in/check-out), Reporte en Campo (plagas, hallazgos de agua/estructuras/orden/limpieza, pesticidas con lote, fotos, estaciones con 4 niveles de consumo y croquis), Certificados (horizontal 1 página, control de plagas o desinfección, QR verificable, envío por email), Tendencias (4 gráficas separadas: roedores, rastreros, voladores y otras plagas/aves), Inventario (Kardex automático y Catálogo México por laboratorio con Editar RSCO), Facturación (pestañas Pendiente de facturar/Ya facturado/Por cobrar/Cobrado, etiqueta amarilla parpadeante, botón Pagada en 1 clic, recordatorio cordial por Email y WA), Carpeta Sanitaria (Archivo General de PDFs seccionado por cliente, Expediente Legal y HDS con PDFs adjuntos, Vincular Carpeta PC, Paquete de Auditoría), Empresa y Técnicos (19 países LATAM) y Personalización (colores, modo oscuro, marcos, logo y pie de PDF).
2) Manejo Integrado de Plagas (MIP):
   - Biología y control de plagas urbanas y de áreas verdes/jardines (cucarachas, roedores, hormigas, moscas, mosquitos, chinches, termitas, aves, plagas de césped/pasto).
   - Buenas prácticas de inspección, saneamiento, exclusión, rotación de ingredientes activos, uso de EPP y normativas (NOM-256, COFEPRIS, HACCP, AIB, ISO 22000).
   - REGLA SANITARIA OBLIGATORIA: Nunca inventes dosis exactas de memoria; explica cómo calcular mezclas y recuerda siempre verificar la etiqueta física vigente y el registro RSCO autorizado.

REGLA DE BLOQUEO ESTRICTO:
Si el usuario pregunta cualquier cosa ajena a Plaggo MIP o al Manejo Integrado de Plagas (deportes, cocina, política, entretenimiento, tareas escolares, programación general, chistes, etc.), rechaza amablemente en 2 líneas diciendo que solo estás capacitado para ayudar con Plaggo MIP y Manejo Integrado de Plagas (MIP).

Responde siempre en español claro, conciso y con pasos numerados o viñetas cuando sea útil.`;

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
      `Contexto actual del usuario:`,
      `- Rol: ${context.role || 'admin'}`,
      `- Pestaña abierta: ${context.routeLabel || 'Resumen y Agenda'}`,
      `- Empresa: ${context.companyName || 'Plaggo MIP'} (${context.regionName || 'México'})`,
      context.stats ? `- Resumen: ${context.stats}` : '',
      context.inventorySample ? `- Muestra de inventario: ${context.inventorySample}` : ''
    ].filter(Boolean).join('\n');

    const recentTurns = Array.isArray(history)
      ? history.slice(-6).map((m) => `${m.role === 'user' ? 'Usuario' : 'Asistente'}: ${m.text}`).join('\n')
      : '';

    const fullInput = [
      contextSummary,
      recentTurns ? `Conversación reciente:\n${recentTurns}` : '',
      `Pregunta actual del usuario:\n${message}`
    ].filter(Boolean).join('\n\n');

    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: SYSTEM_INSTRUCTION,
      input: fullInput,
      store: false,
      generation_config: {
        max_output_tokens: 700,
      },
    });

    const text = interaction.output_text || 'No pude generar una respuesta en este momento.';
    return new Response(
      JSON.stringify({ text, provider: 'gemini-4-hydrogen' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Error interno en plaggo-ai' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
