import { type NextRequest, NextResponse } from "next/server";
import "@/lib/render";
import { renderSection } from "@/lib/render/registry";
import {
  CART_COOKIE,
  addLine,
  cartCookieHeader,
  cartJson,
  cartTotals,
  changeLine,
  emptyCart,
  itemJson,
  parseCart,
  serializeCart,
  setQuantity,
  type CartState,
} from "@/lib/cart";
import { findVariant } from "@/lib/products";

/**
 * Shopify AJAX Cart API on the cookie cart (src/proxy.ts rewrites /cart.js, /cart/{add,change,update,clear}.js and
 * POST /cart here). Request formats: JSON, FormData or urlencoded, like Shopify accepts.
 */
type Body = Record<string, unknown>;

function formToObject(entries: Iterable<[string, FormDataEntryValue]>): Body {
  const out: Body = {};
  for (const [rawKey, value] of entries) {
    if (typeof value !== "string") continue;
    const parts = rawKey.replace(/\]/g, "").split("[");
    let node: Record<string, unknown> = out;
    parts.forEach((part, i) => {
      const key = part === "" ? String(Object.keys(node).length) : part;
      if (i === parts.length - 1) node[key] = value;
      else node = (node[key] ??= {}) as Record<string, unknown>;
    });
  }
  return out;
}

async function readBody(request: NextRequest): Promise<Body> {
  const type = request.headers.get("content-type") ?? "";
  const query = formToObject(request.nextUrl.searchParams.entries());
  delete query.path;
  if (request.method !== "POST") return query;
  try {
    if (type.includes("application/json")) return { ...query, ...((await request.json()) as Body) };
    if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded"))
      return { ...query, ...formToObject((await request.formData()).entries()) };
    const text = await request.text();
    if (text.trim().startsWith("{")) return { ...query, ...(JSON.parse(text) as Body) };
    return { ...query, ...formToObject(new URLSearchParams(text).entries()) };
  } catch {
    return query;
  }
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
const int = (v: unknown, fallback: number) => {
  const n = parseInt(String(v), 10);
  return Number.isFinite(n) ? n : fallback;
};
const strings = (v: unknown): Record<string, string> =>
  v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, String(x)])) : {};

function error(status: number, description: string, message = "Cart Error") {
  return NextResponse.json({ status, message, description }, { status });
}

async function renderSections(body: Body, cart: CartState, request: NextRequest) {
  const ids = (Array.isArray(body.sections) ? body.sections.map(String) : String(body.sections ?? "").split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  if (!ids.length) return undefined;
  let sectionsPath = typeof body.sections_url === "string" ? body.sections_url : "/";
  try {
    sectionsPath = new URL(sectionsPath, request.nextUrl.origin).pathname;
  } catch {
    sectionsPath = "/";
  }
  const out: Record<string, string | null> = {};
  for (const id of ids) {
    out[id] = await renderSection({ sectionId: id, type: id.split("__").pop() ?? id, path: sectionsPath, searchParams: new URLSearchParams(), cookieHeader: cartCookieHeader(cart) });
  }
  return out;
}

function withCookie(response: NextResponse, cart: CartState) {
  response.cookies.set(CART_COOKIE, serializeCart(cart), { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 14 });
  return response;
}

const noStore = { "cache-control": "no-store" };

export async function GET(request: NextRequest, ctx: RouteContext<"/api/cart/[action]">) {
  return handle(request, ctx);
}

export async function POST(request: NextRequest, ctx: RouteContext<"/api/cart/[action]">) {
  return handle(request, ctx);
}

async function handle(request: NextRequest, ctx: RouteContext<"/api/cart/[action]">) {
  const { action } = await ctx.params;
  const cart = parseCart(request.cookies.get(CART_COOKIE)?.value);
  const body = await readBody(request);

  switch (action) {
    case "get":
      return withCookie(NextResponse.json(cartJson(cart), { headers: noStore }), cart);

    case "add": {
      const requested = body.items
        ? list(body.items).map((it) => it as Body)
        : body.id != null
          ? [{ id: body.id, quantity: body.quantity, properties: body.properties, selling_plan: body.selling_plan, parent_line_key: body.parent_line_key }]
          : [];
      if (!requested.length) return error(400, "Parameter Missing or Invalid: Required parameter missing or invalid: items", "Parameter Missing or Invalid");
      const added = [];
      for (const it of requested) {
        const found = findVariant(int(it.id, -1));
        if (!found) return error(404, "Cannot find variant", "Cart Error");
        if (!found.variant.available) return error(422, `The product '${found.product.title}' is already sold out.`);
        const plan = it.selling_plan ? int(it.selling_plan, 0) || undefined : undefined;
        added.push(addLine(cart, found.variant.id, Math.max(1, int(it.quantity, 1)), strings(it.properties), plan, typeof it.parent_line_key === "string" ? it.parent_line_key : undefined));
      }
      const { discount } = cartTotals(cart);
      const items = added.map((l) => itemJson(l, discount));
      const payload: Body = body.items ? { items } : { ...items[0] };
      const sections = await renderSections(body, cart, request);
      if (sections) payload.sections = sections;
      return withCookie(NextResponse.json(payload, { headers: noStore }), cart);
    }

    case "change": {
      const quantity = int(body.quantity, NaN);
      const line = body.line != null ? int(body.line, 0) : undefined;
      const props = body.properties ? strings(body.properties) : undefined;
      const plan = body.selling_plan === null || body.selling_plan === "" ? null : body.selling_plan ? int(body.selling_plan, 0) : undefined;
      if (Number.isNaN(quantity) && !props && plan === undefined) return error(400, "Parameter Missing or Invalid: Required parameter missing or invalid: quantity", "Parameter Missing or Invalid");
      const ref = { id: body.id as string | undefined, line };
      const ok = changeLine(cart, ref, Number.isNaN(quantity) ? undefined : quantity, props, plan);
      if (!ok) return error(400, "Cannot find line item to update", "Cart Error");
      if (typeof body.note === "string") cart.note = body.note;
      return respondWithCart(body, cart, request);
    }

    case "update": {
      if (typeof body.note === "string") cart.note = body.note;
      if (body.attributes) cart.attributes = { ...cart.attributes, ...strings(body.attributes) };
      applyUpdates(cart, body.updates);
      return respondWithCart(body, cart, request);
    }

    case "clear":
      return respondWithCart(body, { ...emptyCart(), token: cart.token }, request);

    case "submit": {
      if (typeof body.note === "string") cart.note = body.note;
      applyUpdates(cart, body.updates);
      return withCookie(NextResponse.redirect(new URL("/cart", request.nextUrl.origin), 303), cart);
    }
  }
  return error(404, "Not found", "Not Found");
}

function applyUpdates(cart: CartState, updates: unknown) {
  if (!updates || typeof updates !== "object") return;
  if (Array.isArray(updates) || Object.keys(updates).every((k) => /^\d+$/.test(k) && Number(k) < 1000)) {
    const lines = [...cart.lines];
    list(updates).forEach((q, i) => {
      if (lines[i]) lines[i].qty = Math.max(0, int(q, lines[i].qty));
    });
    cart.lines = cart.lines.filter((l) => l.qty > 0);
    return;
  }
  for (const [ref, q] of Object.entries(updates as Record<string, unknown>)) setQuantity(cart, ref, int(q, 0));
}

async function respondWithCart(body: Body, cart: CartState, request: NextRequest) {
  const payload: Body = cartJson(cart);
  const sections = await renderSections(body, cart, request);
  if (sections) payload.sections = sections;
  return withCookie(NextResponse.json(payload, { headers: noStore }), cart);
}
