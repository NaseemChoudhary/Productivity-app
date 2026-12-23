/**
 * Google Apps Script Web App client.
 * Uses text/plain POST payloads to avoid CORS preflight restrictions.
 */

async function parseJsonResponse(res) {
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("Unexpected response from Google Apps Script");
  }
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json;
}

function buildGetUrl(baseUrl, params) {
  const url = new URL(baseUrl);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      url.searchParams.set(k, v);
    }
  });
  return url.toString();
}

async function postAction(baseUrl, body) {
  const res = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8",
    },
    body: JSON.stringify(body),
  });
  return parseJsonResponse(res);
}

export async function pingSheet(baseUrl, token = "") {
  const url = buildGetUrl(baseUrl, { action: "ping", token });
  const res = await fetch(url, { method: "GET" });
  return parseJsonResponse(res);
}

export async function fetchAllFromSheet(baseUrl, token = "") {
  const url = buildGetUrl(baseUrl, { action: "syncAll", token });
  const res = await fetch(url, { method: "GET" });
  return parseJsonResponse(res);
}

export async function upsertSheetRecord(baseUrl, token, sheet, record) {
  return postAction(baseUrl, {
    action: "upsert",
    token,
    sheet,
    record,
  });
}

export async function deleteSheetRecord(baseUrl, token, sheet, id) {
  return postAction(baseUrl, {
    action: "delete",
    token,
    sheet,
    id,
  });
}

export async function replaceAllInSheet(baseUrl, token, data) {
  return postAction(baseUrl, {
    action: "replaceAll",
    token,
    data,
  });
}

export async function testNotionConnection(baseUrl, token, notionConfig) {
  return postAction(baseUrl, {
    action: "testNotion",
    token,
    notionConfig,
  });
}

export async function syncNotionData(baseUrl, token, notionConfig, localData) {
  return postAction(baseUrl, {
    action: "syncNotion",
    token,
    notionConfig,
    data: localData,
  });
}
