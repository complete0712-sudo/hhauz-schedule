// SAMDO — 이미지 생성·검수 공급자 호출 (OpenAI / Gemini)
//
// 키는 서버 환경변수에서만 읽는다(명령서 5장 보안). 브라우저로 나가는 값은 키가 아니라
// "설정되어 있는가"라는 참/거짓뿐이다.
//   OPENAI_API_KEY      — 이미지 편집·생성(기본 공급자)
//   GEMINI_API_KEY      — 계약서 인식에서 이미 쓰는 키. 없으면 Redis `hhauz:gemini:key` 도 본다.
//   SAMDO_ENABLED=0     — 모듈 전체 차단(배포 사고 때)
//   SAMDO_IMAGE_MODEL · SAMDO_GEMINI_IMAGE_MODEL · SAMDO_REVIEW_MODEL — 모델 지정
//
// 실패는 전부 { ok:false, code, message } 로 돌려준다. 예외를 위로 던져 500 이 되게 두지 않는다.

import { readKey } from '../store.js';
import { normalizeUrl } from './comfyui.js';

const GEMINI_KEY_NAME = 'hhauz:gemini:key'; /* 기존 계약서 인식과 같은 키 저장소 */
const OPENAI_BASE = String(process.env.OPENAI_API_BASE || 'https://api.openai.com/v1').replace(/\/+$/, '');
const GEMINI_BASE = String(process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');

/* 이미지가 아닌 모델을 고르지 않게 거르는 이름들(계약서 인식의 MODEL_SKIP 과 같은 취지). */
const MODEL_SKIP = /(tts|live|audio|native|embedding|embed|transcribe|robotics|veo|imagen|gemma|learnlm|computer-use|thinking)/i;

export function openaiKey() {
  return String(process.env.OPENAI_API_KEY || '').trim();
}

export async function geminiKey() {
  var env = String(process.env.GEMINI_API_KEY || '').trim();
  if (env) return env;
  try {
    var stored = String((await readKey(GEMINI_KEY_NAME)) || '').trim();
    if (stored) return stored;
  } catch (e) {}
  return '';
}

/* 관리자 화면·상태 응답에 쓰는 "키가 있는가" — 값은 절대 내보내지 않는다. */
export async function providerStatus() {
  var g = '';
  try { g = await geminiKey(); } catch (e) { g = ''; }
  return {
    openai: !!openaiKey(),
    gemini: !!g,
    defaultImageProvider: openaiKey() ? 'openai' : (g ? 'gemini' : '')
  };
}

function abortAfter(ms) {
  var ctl = new AbortController();
  var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, Math.max(1000, Math.round(ms || 45000)));
  return { signal: ctl.signal, done: function () { clearTimeout(timer); } };
}

function errText(data, fallback) {
  var d = data || {};
  var e = d.error;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') return String(e.message || e.status || JSON.stringify(e).slice(0, 200));
  return fallback;
}

/* ============================================================ OpenAI — 이미지 편집 */

/*
 * POST /v1/images/edits (multipart/form-data)
 *   image  : 원본 사진
 *   prompt : SAMDO 가 만든 최종 프롬프트
 *   model  : gpt-image-2.x
 *   size / quality / n=1
 * 결과: { ok, base64, mime, usage, ms } | { ok:false, code, message }
 */
export async function openaiEdit(opts) {
  var o = opts || {};
  var key = openaiKey();
  if (!key) return { ok: false, code: 'SAMDO_KEY_MISSING', message: 'OPENAI_API_KEY 가 설정되지 않았습니다.' };
  var form = new FormData();
  var bytes = Buffer.from(String(o.imageBase64 || ''), 'base64');
  if (!bytes.length) return { ok: false, code: 'SAMDO_BAD_IMAGE', message: '원본 이미지가 비어 있습니다.' };
  form.append('image', new Blob([bytes], { type: o.mime || 'image/png' }), 'source.' + (o.mime === 'image/jpeg' ? 'jpg' : (o.mime === 'image/webp' ? 'webp' : 'png')));
  form.append('prompt', String(o.prompt || '').slice(0, 32000));
  form.append('model', String(o.model || 'gpt-image-2.6-sunburst'));
  form.append('n', '1');
  if (o.size) form.append('size', String(o.size));
  if (o.quality) form.append('quality', String(o.quality));

  var t0 = Date.now();
  var ac = abortAfter(o.timeoutMs);
  try {
    var res = await fetch(OPENAI_BASE + '/images/edits', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key },
      body: form,
      signal: ac.signal
    });
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    var ms = Date.now() - t0;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: res.status === 401 || res.status === 403 ? 'SAMDO_AUTH_FAILED' : 'SAMDO_API_ERROR',
        message: errText(data, 'OpenAI 응답 오류 (' + res.status + ')').slice(0, 300),
        ms: ms
      };
    }
    var row = data && Array.isArray(data.data) ? data.data[0] : null;
    var b64 = row && (row.b64_json || row.base64 || '');
    if (!b64) return { ok: false, code: 'SAMDO_EMPTY_RESULT', message: '이미지 결과가 비어 있습니다.', ms: ms };
    return {
      ok: true,
      base64: b64,
      mime: row.mime_type || 'image/png',
      usage: data.usage || null,
      ms: ms,
      model: String(o.model || ''),
      revisedPrompt: row.revised_prompt || ''
    };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return { ok: false, code: aborted ? 'SAMDO_TIMEOUT' : 'SAMDO_NETWORK', message: aborted ? 'OpenAI 호출 시간 초과' : String((e && e.message) || e).slice(0, 200), ms: Date.now() - t0 };
  } finally {
    ac.done();
  }
}

/* ============================================================ OpenAI — 검수(비전) */

export async function openaiReview(opts) {
  var o = opts || {};
  var key = openaiKey();
  if (!key) return { ok: false, code: 'SAMDO_KEY_MISSING', message: 'OPENAI_API_KEY 가 설정되지 않았습니다.' };
  var model = String(o.model || process.env.SAMDO_REVIEW_MODEL || 'gpt-4.1-mini');
  var body = {
    model: model,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: o.prompt },
        { type: 'text', text: 'IMAGE 1 = original' },
        { type: 'image_url', image_url: { url: 'data:' + (o.originalMime || 'image/png') + ';base64,' + o.originalBase64 } },
        { type: 'text', text: 'IMAGE 2 = result' },
        { type: 'image_url', image_url: { url: 'data:' + (o.resultMime || 'image/png') + ';base64,' + o.resultBase64 } }
      ]
    }]
  };
  var t0 = Date.now();
  var ac = abortAfter(o.timeoutMs);
  try {
    var res = await fetch(OPENAI_BASE + '/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ac.signal
    });
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (!res.ok) {
      return { ok: false, status: res.status, code: 'SAMDO_REVIEW_ERROR', message: errText(data, 'OpenAI 검수 응답 오류 (' + res.status + ')').slice(0, 300) };
    }
    var msg = data && data.choices && data.choices[0] && data.choices[0].message;
    var content = msg && (typeof msg.content === 'string' ? msg.content : '');
    var parsed = null;
    try { parsed = JSON.parse(content); } catch (e) { parsed = null; }
    if (!parsed) return { ok: false, code: 'SAMDO_REVIEW_PARSE', message: '검수 응답을 해석하지 못했습니다.' };
    return { ok: true, review: parsed, model: model, usage: data.usage || null, ms: Date.now() - t0 };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return { ok: false, code: aborted ? 'SAMDO_REVIEW_TIMEOUT' : 'SAMDO_NETWORK', message: aborted ? '검수 호출 시간 초과' : String((e && e.message) || e).slice(0, 200) };
  } finally {
    ac.done();
  }
}

/* ============================================================ Gemini — 모델 찾기 */

/* 이미지 생성/편집이 가능한 Gemini 모델 목록. 못 찾으면 빈 배열. */
export async function geminiImageModels(key) {
  var k = key || await geminiKey();
  if (!k) return [];
  var ac = abortAfter(8000);
  try {
    var res = await fetch(GEMINI_BASE + '/models?pageSize=200', { headers: { 'x-goog-api-key': k }, signal: ac.signal });
    if (!res.ok) return [];
    var data = await res.json().catch(function () { return null; });
    var rows = Array.isArray(data && data.models) ? data.models : [];
    return rows.map(function (m) {
      return {
        name: String((m && m.name) || '').replace(/^models\//, ''),
        methods: Array.isArray(m && m.supportedGenerationMethods) ? m.supportedGenerationMethods : []
      };
    }).filter(function (m) {
      return m.name && m.methods.indexOf('generateContent') >= 0
        && /image/i.test(m.name) && !MODEL_SKIP.test(m.name);
    }).map(function (m) { return m.name; });
  } catch (e) {
    return [];
  } finally {
    ac.done();
  }
}

function geminiAspect(size) {
  var s = String(size || '');
  if (s === '1024x1024') return '1:1';
  if (s === '1024x1536') return '2:3';
  if (s === '1536x1024') return '3:2';
  return '';
}

/*
 * Gemini 이미지 편집/생성.
 * generateContent 에 원본 이미지 + 프롬프트를 넣고, 응답 parts 의 inlineData(base64)를 꺼낸다.
 * imageConfig(비율)를 거부하는 모델이 있으므로 400 이면 빼고 한 번 더 부른다.
 */
export async function geminiEdit(opts) {
  var o = opts || {};
  var key = o.key || await geminiKey();
  if (!key) return { ok: false, code: 'SAMDO_KEY_MISSING', message: 'GEMINI_API_KEY 가 설정되지 않았습니다.' };
  var model = String(o.model || process.env.SAMDO_GEMINI_IMAGE_MODEL || '');
  if (!model) {
    var found = await geminiImageModels(key);
    model = found[0] || '';
  }
  if (!model) return { ok: false, code: 'SAMDO_NO_MODEL', message: '사용할 수 있는 Gemini 이미지 모델을 찾지 못했습니다.' };

  async function once(withAspect) {
    var gen = { responseModalities: ['TEXT', 'IMAGE'] };
    var aspect = geminiAspect(o.size);
    if (withAspect && aspect) gen.imageConfig = { aspectRatio: aspect };
    var body = {
      contents: [{
        role: 'user',
        parts: [
          { text: String(o.prompt || '').slice(0, 30000) },
          { inline_data: { mime_type: o.mime || 'image/png', data: String(o.imageBase64 || '') } }
        ]
      }],
      generationConfig: gen
    };
    var t0 = Date.now();
    var ac = abortAfter(o.timeoutMs);
    try {
      var res = await fetch(GEMINI_BASE + '/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: ac.signal
      });
      var text = await res.text();
      var data = null;
      try { data = JSON.parse(text); } catch (e) { data = null; }
      var ms = Date.now() - t0;
      if (!res.ok) {
        return { ok: false, status: res.status, code: res.status === 401 || res.status === 403 ? 'SAMDO_AUTH_FAILED' : 'SAMDO_API_ERROR', message: errText(data, 'Gemini 응답 오류 (' + res.status + ')').slice(0, 300), model: model, ms: ms };
      }
      var cand = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
      var parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      var img = null;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i] || {};
        var inline = p.inlineData || p.inline_data;
        if (inline && inline.data) { img = inline; break; }
      }
      if (!img) {
        return { ok: false, code: 'SAMDO_EMPTY_RESULT', message: 'Gemini 응답에 이미지가 없습니다.' + (cand && cand.finishReason ? ' (' + cand.finishReason + ')' : ''), model: model, ms: ms };
      }
      return {
        ok: true,
        base64: img.data,
        mime: img.mimeType || img.mime_type || 'image/png',
        usage: (data && data.usageMetadata) || null,
        ms: ms,
        model: model
      };
    } catch (e) {
      var aborted = e && e.name === 'AbortError';
      return { ok: false, code: aborted ? 'SAMDO_TIMEOUT' : 'SAMDO_NETWORK', message: aborted ? 'Gemini 호출 시간 초과' : String((e && e.message) || e).slice(0, 200), model: model, ms: Date.now() - t0 };
    } finally {
      ac.done();
    }
  }

  var first = await once(true);
  if (first.ok || first.status !== 400) return first;
  return once(false);
}

/* ============================================================ Gemini — 검수(비전) */

export async function geminiReview(opts) {
  var o = opts || {};
  var key = o.key || await geminiKey();
  if (!key) return { ok: false, code: 'SAMDO_KEY_MISSING', message: 'GEMINI_API_KEY 가 설정되지 않았습니다.' };
  var model = String(o.model || process.env.SAMDO_REVIEW_MODEL || 'gemini-3.6-flash');
  var body = {
    contents: [{
      role: 'user',
      parts: [
        { text: o.prompt },
        { text: 'IMAGE 1 = original' },
        { inline_data: { mime_type: o.originalMime || 'image/png', data: String(o.originalBase64 || '') } },
        { text: 'IMAGE 2 = result' },
        { inline_data: { mime_type: o.resultMime || 'image/png', data: String(o.resultBase64 || '') } }
      ]
    }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 2048 }
  };
  var t0 = Date.now();
  var ac = abortAfter(o.timeoutMs);
  try {
    var res = await fetch(GEMINI_BASE + '/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: ac.signal
    });
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (!res.ok) {
      return { ok: false, status: res.status, code: 'SAMDO_REVIEW_ERROR', message: errText(data, 'Gemini 검수 응답 오류 (' + res.status + ')').slice(0, 300) };
    }
    var cand = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
    var parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
    var out = parts.map(function (p) { return (p && p.text) || ''; }).join('').trim();
    if (!out) return { ok: false, code: 'SAMDO_REVIEW_PARSE', message: '검수 응답이 비어 있습니다.' };
    var clean = out.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var parsed = null;
    try { parsed = JSON.parse(clean); } catch (e) {
      var m = clean.match(/\{[\s\S]*\}/);
      if (m) { try { parsed = JSON.parse(m[0]); } catch (e2) { parsed = null; } }
    }
    if (!parsed) return { ok: false, code: 'SAMDO_REVIEW_PARSE', message: '검수 응답을 해석하지 못했습니다.' };
    return { ok: true, review: parsed, model: model, usage: data.usageMetadata || null, ms: Date.now() - t0 };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return { ok: false, code: aborted ? 'SAMDO_REVIEW_TIMEOUT' : 'SAMDO_NETWORK', message: aborted ? '검수 호출 시간 초과' : String((e && e.message) || e).slice(0, 200) };
  } finally {
    ac.done();
  }
}

/* ============================================================ 공통 선택 */

/*
 * 설정·키를 보고 실제로 쓸 공급자를 정한다.
 *   image : { provider:'openai'|'gemini'|'comfyui', model, key, url }
 *   review: { provider:'gemini'|'openai'|'off', model }
 *   comfy : 저장된 ComfyUI 주소(있을 때만) — 화면 표시·실행에 함께 넘긴다
 *
 * v40.79 — 대표님 PC 의 ComfyUI 를 이미지 엔진으로 쓸 수 있다.
 *   `imageProvider:'comfyui'` 는 저장된 주소로만 돌고, 주소가 없으면 image 는 null(작업을 만들지 않는다).
 *   `auto` 는 ComfyUI 주소가 저장되어 있으면 ComfyUI 먼저(대표님 PC 가 엔진), 없으면 OpenAI → Gemini.
 *   ComfyUI 가 꺼져 있을 때를 대비해 OpenAI/Gemini 키가 있으면 fallback 으로 함께 넘긴다.
 */
export async function resolveProviders(cfg) {
  var c = cfg || {};
  var okey = openaiKey();
  var gkey = await geminiKey();
  var comfyUrl = normalizeUrl(c.comfyuiUrl || '');
  var comfy = comfyUrl ? {
    provider: 'comfyui', url: comfyUrl, models: (c.comfyModels && typeof c.comfyModels === 'object') ? c.comfyModels : {},
    /* v40.83 — auto | sdxl | qwen */
    engine: ['auto', 'sdxl', 'qwen'].indexOf(String(c.comfyEngine)) >= 0 ? String(c.comfyEngine) : 'auto'
  } : null;
  var want = String(c.imageProvider || 'auto');
  var image = null;
  if (want === 'comfyui') image = comfy;
  else if (want === 'openai' && okey) image = { provider: 'openai', model: String(c.imageModel || ''), key: okey };
  else if (want === 'gemini' && gkey) image = { provider: 'gemini', model: String(c.imageModel || ''), key: gkey };
  else if (want === 'auto' || want === '') {
    if (comfy) image = comfy;
    else if (okey) image = { provider: 'openai', model: String(c.imageModel || ''), key: okey };
    else if (gkey) image = { provider: 'gemini', model: String(c.imageModel || ''), key: gkey };
  }
  /* ComfyUI 로 돌다가 PC 가 꺼져 있으면 쓸 대체 엔진 — 키가 있을 때만. */
  var fallback = null;
  if (image && image.provider === 'comfyui') {
    if (okey) fallback = { provider: 'openai', model: String(c.imageModel || ''), key: okey };
    else if (gkey) fallback = { provider: 'gemini', model: String(c.imageModel || ''), key: gkey };
  }
  var rwant = String(c.reviewProvider || 'auto');
  var review = null;
  if (rwant === 'off') review = { provider: 'off', model: '' };
  else if (rwant === 'gemini' && gkey) review = { provider: 'gemini', model: String(c.reviewModel || '') };
  else if (rwant === 'openai' && okey) review = { provider: 'openai', model: String(c.reviewModel || '') };
  else if (rwant === 'auto' || rwant === '') {
    if (gkey) review = { provider: 'gemini', model: String(c.reviewModel || '') };
    else if (okey) review = { provider: 'openai', model: String(c.reviewModel || '') };
    else review = { provider: 'off', model: '' };
  }
  return {
    image: image, review: review, comfy: comfy, fallback: fallback,
    keys: { openai: !!okey, gemini: !!gkey, comfyui: !!comfy },
    /* v40.83 — 공간 사진 자동 인식(기본 켬, 키가 있을 때만 실제로 돈다) */
    sceneAnalysis: c.sceneAnalysis !== false
  };
}

/* ============================================================ 이미지 한 장 → JSON (v40.83 장면 분석) */

/*
 * 사진 한 장을 비전 모델에 보여 주고 JSON 하나를 받는다. 공간 사진 자동 인식(scene.js)이 쓴다.
 *   provider: 'gemini' | 'openai' (키가 있는 쪽) · 실패는 { ok:false, code, message }
 */
export async function visionJson(opts) {
  var o = opts || {};
  var provider = String(o.provider || '');
  var t0 = Date.now();
  var ac = abortAfter(o.timeoutMs || 15000);
  try {
    var out = '';
    var model = '';
    if (provider === 'gemini') {
      var gkey = o.key || await geminiKey();
      if (!gkey) return { ok: false, code: 'SAMDO_KEY_MISSING', message: 'GEMINI_API_KEY 가 없습니다.' };
      model = String(o.model || process.env.SAMDO_SCENE_MODEL || process.env.SAMDO_REVIEW_MODEL || 'gemini-3.6-flash');
      var gres = await fetch(GEMINI_BASE + '/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: o.prompt }, { inline_data: { mime_type: o.mime || 'image/png', data: String(o.base64 || '') } }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 1500 }
        }),
        signal: ac.signal
      });
      var gtext = await gres.text();
      var gdata = null;
      try { gdata = JSON.parse(gtext); } catch (e) { gdata = null; }
      if (!gres.ok) return { ok: false, status: gres.status, code: 'SAMDO_VISION_ERROR', message: errText(gdata, 'Gemini 응답 오류 (' + gres.status + ')').slice(0, 300) };
      var cand = gdata && Array.isArray(gdata.candidates) ? gdata.candidates[0] : null;
      var parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      out = parts.map(function (p) { return (p && p.text) || ''; }).join('').trim();
    } else if (provider === 'openai') {
      var okey = o.key || openaiKey();
      if (!okey) return { ok: false, code: 'SAMDO_KEY_MISSING', message: 'OPENAI_API_KEY 가 없습니다.' };
      model = String(o.model || process.env.SAMDO_SCENE_MODEL || process.env.SAMDO_REVIEW_MODEL || 'gpt-4.1-mini');
      var ores = await fetch(OPENAI_BASE + '/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + okey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model, temperature: 0, response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: [
            { type: 'text', text: o.prompt },
            { type: 'image_url', image_url: { url: 'data:' + (o.mime || 'image/png') + ';base64,' + o.base64 } }
          ] }]
        }),
        signal: ac.signal
      });
      var otext = await ores.text();
      var odata = null;
      try { odata = JSON.parse(otext); } catch (e) { odata = null; }
      if (!ores.ok) return { ok: false, status: ores.status, code: 'SAMDO_VISION_ERROR', message: errText(odata, 'OpenAI 응답 오류 (' + ores.status + ')').slice(0, 300) };
      var msg = odata && odata.choices && odata.choices[0] && odata.choices[0].message;
      out = String((msg && msg.content) || '').trim();
    } else {
      return { ok: false, code: 'SAMDO_NO_VISION', message: '사진을 분석할 키(Gemini 또는 OpenAI)가 없습니다.' };
    }
    var body = out.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var parsed = null;
    try { parsed = JSON.parse(body); } catch (e) {
      var m = body.match(/\{[\s\S]*\}/);
      if (m) { try { parsed = JSON.parse(m[0]); } catch (e2) { parsed = null; } }
    }
    if (!parsed || typeof parsed !== 'object') return { ok: false, code: 'SAMDO_VISION_PARSE', message: '분석 응답을 해석하지 못했습니다.' };
    return { ok: true, json: parsed, provider: provider, model: model, ms: Date.now() - t0 };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return { ok: false, code: aborted ? 'SAMDO_VISION_TIMEOUT' : 'SAMDO_NETWORK', message: aborted ? '사진 분석 시간 초과' : String((e && e.message) || e).slice(0, 200) };
  } finally {
    ac.done();
  }
}
