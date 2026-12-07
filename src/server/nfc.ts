import express, { NextFunction, Request, RequestHandler, Response } from 'express';
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

type SessionUser = { id: string; name?: string; email?: string; role?: string };
type SessionRequest = Request & { user?: SessionUser };
type Dependencies = {
  supabase: SupabaseClient;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  rateLimiters: { api: RequestHandler; createOrder: RequestHandler; submitPayment: RequestHandler };
};

const text = (value: unknown, max = 500): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';
const number = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isValidNfcUtr = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9-]{6,80}$/.test(value.trim());
export const calculateNfcLineTotal = (unitPrice: number, quantity: number): number => Math.round(unitPrice * quantity * 100) / 100;
const fail = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
const adminActor = (req: SessionRequest) => text(req.user?.id, 160) || 'admin';

export function createNfcRouter({ supabase, requireAuth, requireAdmin, rateLimiters }: Dependencies) {
  const router = express.Router();
  router.use(rateLimiters.api);
  // Express 4 does not automatically forward rejected async route promises.
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const original = (router[method] as (...args: any[]) => any).bind(router);
    (router as any)[method] = (...args: any[]) => {
      const [route, ...handlers] = args;
      return original(route, ...handlers.map((handler: any) => (
        typeof handler === 'function' && handler.length < 4
          ? (req: Request, res: Response, next: NextFunction) => {
              try {
                const result = handler(req, res, next);
                if (result && typeof result.catch === 'function') result.catch(next);
              } catch (error) { next(error); }
            }
          : handler
      )));
    };
  }

  const requireCustomer: RequestHandler = (req, res, next) => {
    const user = (req as SessionRequest).user;
    if (!user || user.role !== 'customer') return fail(res, 403, 'A customer account is required for NFC checkout.');
    next();
  };

  // Public catalogue exposes active products only. Prices are always recalculated server-side.
  router.get('/nfc/products', async (_req, res) => {
    const { data, error } = await supabase.from('nfc_products')
      .select('id,slug,name,short_description,description,product_type,image_urls,base_price,currency,min_quantity,stock_status,customization_schema')
      .eq('is_active', true).neq('stock_status', 'discontinued').neq('stock_status', 'out_of_stock')
      .order('display_order', { ascending: true }).order('name');
    if (error) return fail(res, 500, 'Unable to load NFC products.');
    return res.json({ products: data || [] });
  });

  router.get('/customer/nfc/orders', requireAuth, requireCustomer, async (req: SessionRequest, res) => {
    const { data, error } = await supabase.from('nfc_orders').select('id,order_number,order_type,status,payment_status,business_name,subtotal,discount_amount,shipping_amount,tax_amount,total_amount,currency,requested_delivery_date,created_at,updated_at,nfc_order_items(id,order_id,product_name_snapshot,sku_snapshot,quantity,unit_price,line_total,customization,created_at),nfc_quote_revisions(id,order_id,revision_number,status,line_items,subtotal,shipping_amount,tax_amount,total_amount,currency,terms,valid_until,sent_at,responded_at,created_at)')
      .eq('customer_id', req.user!.id).order('created_at', { ascending: false });
    if (error) return fail(res, 500, 'Unable to load your NFC orders.');
    return res.json({ orders: data || [] });
  });

  router.get('/customer/nfc/orders/:id', requireAuth, requireCustomer, async (req: SessionRequest, res) => {
    const { data, error } = await supabase.from('nfc_orders').select('id,order_number,order_type,status,payment_status,business_name,subtotal,discount_amount,shipping_amount,tax_amount,total_amount,currency,requested_delivery_date,created_at,updated_at,nfc_order_items(id,order_id,product_name_snapshot,sku_snapshot,quantity,unit_price,line_total,customization,created_at),nfc_quote_revisions(id,order_id,revision_number,status,line_items,subtotal,shipping_amount,tax_amount,total_amount,currency,terms,valid_until,sent_at,responded_at,created_at)')
      .eq('id', req.params.id).eq('customer_id', req.user!.id).maybeSingle();
    if (error) return fail(res, 500, 'Unable to load this NFC order.');
    if (!data) return fail(res, 404, 'NFC order not found.');
    return res.json({ order: data });
  });

  router.post('/customer/nfc/orders', rateLimiters.createOrder, requireAuth, requireCustomer, async (req: SessionRequest, res) => {
    const body = req.body || {};
    const orderType = body.orderType === 'quotation' ? 'quotation' : body.orderType === 'direct' ? 'direct' : null;
    if (!orderType) return fail(res, 400, 'Choose direct checkout or request a quotation.');
    const customerName = text(req.user!.name || body.customerName, 160);
    const customerPhone = text(body.customerPhone, 40);
    const businessName = text(body.businessName, 180);
    if (!customerName || !customerPhone) return fail(res, 400, 'Name and contact number are required.');
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
    if (orderType === 'direct' && rawItems.length === 0) return fail(res, 400, 'Add at least one product.');
    const productIds = [...new Set(rawItems.map((item: any) => text(item?.productId, 80)).filter((id: string) => uuidLike.test(id)))];
    if (orderType === 'direct' && productIds.length !== rawItems.length) return fail(res, 400, 'One or more selected products are invalid.');
    let products: any[] = [];
    if (productIds.length) {
      const { data, error } = await supabase.from('nfc_products').select('*').in('id', productIds).eq('is_active', true).neq('stock_status', 'out_of_stock').neq('stock_status', 'discontinued');
      if (error) return fail(res, 500, 'Unable to validate selected products.');
      products = data || [];
      if (products.length !== productIds.length) return fail(res, 400, 'A selected product is no longer available.');
    }
    const orderId = crypto.randomUUID();
    const orderNumber = `NFC-${new Date().toISOString().slice(2,10).replace(/-/g,'')}-${orderId.slice(0,8).toUpperCase()}`;
    const itemRows = rawItems.map((raw: any) => {
      const product = products.find((entry) => entry.id === raw.productId);
      const quantity = Math.floor(number(raw.quantity, 0));
      if (!product || quantity < Number(product.min_quantity || 1) || quantity > 10000) return null;
      const unitPrice = Number(product.base_price);
      return {
        order_id: orderId, product_id: product.id, product_name_snapshot: product.name,
        quantity, unit_price: unitPrice, line_total: calculateNfcLineTotal(unitPrice, quantity),
        customization: raw.customization && typeof raw.customization === 'object' ? raw.customization : {},
      };
    });
    if (itemRows.some((row) => !row)) return fail(res, 400, 'Check product quantities and minimum order quantities.');
    const subtotal = itemRows.reduce((sum, row: any) => sum + row.line_total, 0);
    const requestedDetails = text(body.requirements, 4000);
    const order = {
      id: orderId, order_number: orderNumber, customer_id: req.user!.id,
      order_type: orderType, status: orderType === 'direct' ? 'awaiting_payment' : 'quote_requested',
      payment_status: 'pending', customer_name: customerName,
      customer_email: text(req.user!.email || body.customerEmail, 254), customer_phone: customerPhone,
      business_name: businessName || null, billing_address: body.billingAddress || null,
      shipping_address: body.shippingAddress || null, google_review_url: text(body.googleReviewUrl, 1000) || null,
      customization: body.customization && typeof body.customization === 'object' ? body.customization : {},
      customer_notes: requestedDetails || null, subtotal, total_amount: orderType === 'direct' ? subtotal : 0,
      currency: 'INR',
    };
    const { error: insertError } = await supabase.from('nfc_orders').insert(order);
    if (insertError) return fail(res, 500, 'Unable to create your NFC order.');
    if (itemRows.length) {
      const { error: itemsError } = await supabase.from('nfc_order_items').insert(itemRows);
      if (itemsError) {
        await supabase.from('nfc_orders').delete().eq('id', orderId);
        return fail(res, 500, 'Unable to save the selected products.');
      }
    }
    await supabase.from('nfc_order_events').insert({
      order_id: orderId, event_type: orderType === 'direct' ? 'order_created' : 'quote_requested',
      to_status: order.status, actor_id: req.user!.id, actor_role: 'customer',
    });
    return res.status(201).json({ success: true, order: { ...order, items: itemRows } });
  });

  router.post('/customer/nfc/orders/:id/payment', rateLimiters.submitPayment, requireAuth, requireCustomer, async (req: SessionRequest, res) => {
    const utr = text(req.body?.utrNumber, 80);
    if (!isValidNfcUtr(utr)) return fail(res, 400, 'Enter a valid UTR/reference number.');
    const { data: order, error } = await supabase.from('nfc_orders').select('id,status,payment_status')
      .eq('id', req.params.id).eq('customer_id', req.user!.id).maybeSingle();
    if (error) return fail(res, 500, 'Unable to verify this order.');
    if (!order) return fail(res, 404, 'NFC order not found.');
    if (!['awaiting_payment','quote_accepted'].includes(order.status) || order.payment_status === 'paid') return fail(res, 409, 'This order is not awaiting payment.');
    let screenshotPath: string | null = null;
    const screenshotDataUrl = text(req.body?.screenshotDataUrl, 9 * 1024 * 1024);
    if (screenshotDataUrl) {
      const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(screenshotDataUrl);
      if (!match) return fail(res, 400, 'Payment screenshot must be a PNG or JPG image.');
      const buffer = Buffer.from(match[2], 'base64');
      const isPng = match[1] === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const isJpeg = match[1] === 'image/jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024 || (!isPng && !isJpeg)) return fail(res, 400, 'Payment screenshot is invalid or exceeds 5 MB.');
      screenshotPath = `nfc-orders/${order.id}/payments/${randomBytes(16).toString('hex')}.${isPng ? 'png' : 'jpg'}`;
      const { error: uploadError } = await supabase.storage.from('campora-private').upload(screenshotPath, buffer, { contentType: match[1], upsert: false });
      if (uploadError) return fail(res, 500, 'Secure payment screenshot storage is unavailable.');
    }
    const { data: updatedOrder, error: updateError } = await supabase.from('nfc_orders').update({
      utr_number: utr, payment_screenshot_path: screenshotPath, payment_status: 'verification_pending', status: 'payment_verification',
      payment_submitted_at: new Date().toISOString(), payment_rejection_reason: null, updated_at: new Date().toISOString(),
    }).eq('id', order.id).eq('customer_id', req.user!.id).eq('status', order.status).eq('payment_status', order.payment_status).select('id').maybeSingle();
    if (updateError || !updatedOrder) {
      if (screenshotPath) await supabase.storage.from('campora-private').remove([screenshotPath]);
      if (updateError) return fail(res, 500, 'Unable to submit payment details.');
      return fail(res, 409, 'This order changed while you were submitting payment. Refresh and try again.');
    }
    await supabase.from('nfc_order_events').insert({ order_id: order.id, event_type: 'payment_submitted', from_status: order.status, to_status: 'payment_verification', actor_id: req.user!.id, actor_role: 'customer' });
    return res.json({ success: true, message: 'Payment reference submitted for manual verification.' });
  });

  router.patch('/customer/nfc/orders/:id/quote', requireAuth, requireCustomer, async (req: SessionRequest, res) => {
    const action = req.body?.action;
    if (!['accept','decline'].includes(action)) return fail(res, 400, 'Choose accept or decline.');
    const { data: order, error } = await supabase.from('nfc_orders').select('id,status,customer_id')
      .eq('id', req.params.id).eq('customer_id', req.user!.id).maybeSingle();
    if (error) return fail(res, 500, 'Unable to load quotation.');
    if (!order || order.status !== 'quote_prepared') return fail(res, 404, 'No pending quotation was found.');
    const { data: quote, error: quoteError } = await supabase.from('nfc_quote_revisions').select('id,total_amount,valid_until')
      .eq('order_id', order.id).eq('status', 'sent').order('revision_number', { ascending: false }).limit(1).maybeSingle();
    if (quoteError) return fail(res, 500, 'Unable to load active quotation.');
    if (!quote) return fail(res, 404, 'No active quotation was found.');
    if (quote.valid_until && new Date(quote.valid_until).getTime() < Date.now()) return fail(res, 409, 'This quotation has expired. Please request an updated quotation.');
    const now = new Date().toISOString();
    const { data: claimedQuote, error: claimError } = await supabase.from('nfc_quote_revisions')
      .update({ status: action === 'accept' ? 'accepted' : 'declined', responded_at: now })
      .eq('id', quote.id).eq('status', 'sent').select('id').maybeSingle();
    if (claimError) return fail(res, 500, 'Unable to record your quotation response.');
    if (!claimedQuote) return fail(res, 409, 'This quotation has already been answered. Refresh your orders.');
    const nextStatus = action === 'accept' ? 'quote_accepted' : 'quote_requested';
    const { data: updatedOrder, error: updateError } = await supabase.from('nfc_orders')
      .update({ status: nextStatus, ...(action === 'accept' ? { total_amount: quote.total_amount } : {}), updated_at: now })
      .eq('id', order.id).eq('status', 'quote_prepared').select('id').maybeSingle();
    if (updateError || !updatedOrder) {
      await supabase.from('nfc_quote_revisions').update({ status: 'sent', responded_at: null }).eq('id', quote.id).eq('status', action === 'accept' ? 'accepted' : 'declined');
      if (updateError) return fail(res, 500, 'Unable to update quotation order.');
      return fail(res, 409, 'Order status changed while responding. Refresh and try again.');
    }
    await supabase.from('nfc_order_events').insert({ order_id: order.id, event_type: `quote_${action}ed`, from_status: order.status, to_status: nextStatus, actor_id: req.user!.id, actor_role: 'customer' });
    return res.json({ success: true });
  });

  // All routes below are protected by the separate administrator session cookie.
  router.get('/admin/nfc/products', requireAdmin, async (_req, res) => {
    const { data, error } = await supabase.from('nfc_products').select('*').order('display_order').order('name');
    if (error) return fail(res, 500, 'Unable to load product catalogue.');
    return res.json({ products: data || [] });
  });
  router.post('/admin/nfc/products', requireAdmin, async (req: SessionRequest, res) => {
    const body = req.body || {};
    const slug = text(body.slug, 100).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    const name = text(body.name, 180);
    const price = number(body.base_price, -1);
    if (!slug || !name || price < 0) return fail(res, 400, 'Product name, slug and non-negative price are required.');
    const payload = {
      slug, name, short_description: text(body.short_description, 300), description: text(body.description, 4000),
      product_type: 'physical_nfc', image_urls: Array.isArray(body.image_urls) ? body.image_urls.slice(0, 8) : [],
      base_price: price, currency: 'INR', min_quantity: Math.max(1, Math.floor(number(body.min_quantity, 1))),
      stock_status: ['in_stock','made_to_order','out_of_stock','discontinued'].includes(body.stock_status) ? body.stock_status : 'made_to_order',
      customization_schema: body.customization_schema && typeof body.customization_schema === 'object' ? body.customization_schema : {},
      is_active: body.is_active === true, display_order: Math.floor(number(body.display_order, 0)), updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('nfc_products').insert(payload).select('*').single();
    if (error) return fail(res, 400, 'Could not create product. Check that its slug is unique.');
    return res.status(201).json({ product: data });
  });
  router.patch('/admin/nfc/products/:id', requireAdmin, async (req, res) => {
    const body = req.body || {};
    const allowed: Record<string, unknown> = {};
    for (const key of ['name','short_description','description','base_price','min_quantity','stock_status','is_active','display_order','image_urls','customization_schema']) {
      if (body[key] !== undefined) allowed[key] = body[key];
    }
    if (allowed.base_price !== undefined && (!Number.isFinite(Number(allowed.base_price)) || number(allowed.base_price, -1) < 0)) return fail(res, 400, 'Price must be a valid non-negative number.');
    if (allowed.min_quantity !== undefined && (!Number.isInteger(Number(allowed.min_quantity)) || Number(allowed.min_quantity) < 1 || Number(allowed.min_quantity) > 10000)) return fail(res, 400, 'Minimum quantity must be an integer from 1 to 10000.');
    if (allowed.name !== undefined && !text(allowed.name, 180)) return fail(res, 400, 'Product name is required.');
    if (allowed.stock_status !== undefined && !['in_stock','made_to_order','out_of_stock','discontinued'].includes(String(allowed.stock_status))) return fail(res, 400, 'Invalid stock status.');
    if (allowed.is_active !== undefined && typeof allowed.is_active !== 'boolean') return fail(res, 400, 'Product active status must be boolean.');
    if (allowed.image_urls !== undefined && (!Array.isArray(allowed.image_urls) || allowed.image_urls.length > 8 || allowed.image_urls.some((url: unknown) => typeof url !== 'string' || url.length > 1000 || !/^https:\/\//i.test(url)))) return fail(res, 400, 'Product images must be up to 8 HTTPS URLs.');
    if (allowed.display_order !== undefined && (!Number.isInteger(Number(allowed.display_order)) || Number(allowed.display_order) < 0)) return fail(res, 400, 'Display order must be a non-negative integer.');
    if (allowed.customization_schema !== undefined && (!allowed.customization_schema || typeof allowed.customization_schema !== 'object' || Array.isArray(allowed.customization_schema))) return fail(res, 400, 'Customization schema must be an object.');
    allowed.updated_at = new Date().toISOString();
    const { data, error } = await supabase.from('nfc_products').update(allowed).eq('id', req.params.id).select('*').maybeSingle();
    if (error) return fail(res, 400, 'Unable to update product.');
    if (!data) return fail(res, 404, 'Product not found.');
    return res.json({ product: data });
  });
  router.delete('/admin/nfc/products/:id', requireAdmin, async (req, res) => {
    const { data, error } = await supabase.from('nfc_products').update({ is_active: false, stock_status: 'discontinued', updated_at: new Date().toISOString() }).eq('id', req.params.id).select('id').maybeSingle();
    if (error) return fail(res, 500, 'Unable to archive product.');
    if (!data) return fail(res, 404, 'Product not found.');
    return res.json({ success: true });
  });

  router.get('/admin/nfc/orders', requireAdmin, async (req, res) => {
    const status = text(req.query.status, 60);
    let query = supabase.from('nfc_orders').select('*,nfc_order_items(*),nfc_quote_revisions(*)', { count: 'exact' }).order('created_at', { ascending: false }).limit(500);
    if (status) query = query.eq('status', status);
    const { data, error, count } = await query;
    if (error) return fail(res, 500, 'Unable to load NFC orders.');
    return res.json({ orders: data || [], total: count || 0 });
  });
  router.get('/admin/nfc/orders/:id/payment-proof', requireAdmin, async (req, res) => {
    const { data, error } = await supabase.from('nfc_orders').select('payment_screenshot_path,utr_number').eq('id', req.params.id).maybeSingle();
    if (error) return fail(res, 500, 'Unable to load payment proof.');
    if (!data) return fail(res, 404, 'NFC order not found.');
    if (!data.payment_screenshot_path) return res.json({ screenshotUrl: null, utrNumber: data.utr_number });
    const { data: signed, error: signedError } = await supabase.storage.from('campora-private').createSignedUrl(data.payment_screenshot_path, 60 * 5);
    if (signedError) return fail(res, 500, 'Unable to create a secure payment-proof link.');
    return res.json({ screenshotUrl: signed.signedUrl, utrNumber: data.utr_number });
  });

  router.patch('/admin/nfc/orders/:id/payment', requireAdmin, async (req: SessionRequest, res) => {
    const action = req.body?.action;
    if (!['confirm','reject'].includes(action)) return fail(res, 400, 'Choose confirm or reject.');
    const { data: old, error } = await supabase.from('nfc_orders').select('id,status,payment_status').eq('id', req.params.id).maybeSingle();
    if (error) return fail(res, 500, 'Unable to load NFC payment.');
    if (!old) return fail(res, 404, 'NFC order not found.');
    if (old.payment_status !== 'verification_pending') return fail(res, 409, 'This order has no payment awaiting verification.');
    const now = new Date().toISOString();
    const update = action === 'confirm'
      ? { payment_status: 'paid', status: 'paid', payment_verified_at: now, payment_verified_by: adminActor(req), payment_rejection_reason: null, updated_at: now }
      : { payment_status: 'rejected', status: 'awaiting_payment', payment_rejection_reason: text(req.body?.reason, 500) || 'Payment could not be verified.', updated_at: now };
    const { data, error: updateError } = await supabase.from('nfc_orders').update(update)
      .eq('id', old.id).eq('status', old.status).eq('payment_status', 'verification_pending').select('*').maybeSingle();
    if (updateError) return fail(res, 500, 'Unable to update payment verification.');
    if (!data) return fail(res, 409, 'Payment status changed during verification. Refresh and review the order again.');
    await supabase.from('nfc_order_events').insert({ order_id: old.id, event_type: action === 'confirm' ? 'payment_confirmed' : 'payment_rejected', from_status: old.status, to_status: update.status, note: action === 'reject' ? update.payment_rejection_reason : null, actor_id: adminActor(req), actor_role: 'admin' });
    return res.json({ order: data });
  });

  router.patch('/admin/nfc/orders/:id/status', requireAdmin, async (req: SessionRequest, res) => {
    const status = text(req.body?.status, 60);
    const allowed = ['awaiting_payment','payment_verification','in_production','quality_check','ready_to_dispatch','dispatched','delivered','cancelled','rejected'];
    if (!allowed.includes(status)) return fail(res, 400, 'Invalid NFC order status.');
    const { data: old, error } = await supabase.from('nfc_orders').select('id,status,payment_status').eq('id', req.params.id).maybeSingle();
    if (error) return fail(res, 500, 'Unable to load NFC order.');
    if (!old) return fail(res, 404, 'NFC order not found.');
    if (['in_production','quality_check','ready_to_dispatch','dispatched','delivered'].includes(status) && old.payment_status !== 'paid') return fail(res, 409, 'Payment must be verified before fulfilment begins.');
    const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (status === 'paid') { update.payment_status = 'paid'; update.payment_verified_at = new Date().toISOString(); update.payment_verified_by = adminActor(req); }
    const { data, error: updateError } = await supabase.from('nfc_orders').update(update)
      .eq('id', old.id).eq('status', old.status).eq('payment_status', old.payment_status).select('*,nfc_order_items(*)').maybeSingle();
    if (updateError) return fail(res, 500, 'Unable to update NFC order.');
    if (!data) return fail(res, 409, 'Order status changed during this update. Refresh and try again.');
    await supabase.from('nfc_order_events').insert({ order_id: old.id, event_type: 'status_changed', from_status: old.status, to_status: status, actor_id: adminActor(req), actor_role: 'admin' });
    return res.json({ order: data });
  });
  router.post('/admin/nfc/orders/:id/quote', requireAdmin, async (req: SessionRequest, res) => {
    const body = req.body || {};
    const lineItems = Array.isArray(body.lineItems) ? body.lineItems.slice(0, 30) : [];
    const total = number(body.totalAmount, -1);
    const subtotal = number(body.subtotal, total);
    const shipping = number(body.shippingAmount, 0);
    const tax = number(body.taxAmount, 0);
    if (!lineItems.length || total < 0 || subtotal < 0 || shipping < 0 || tax < 0) return fail(res, 400, 'Quotation line items and non-negative amounts are required.');
    const calculatedTotal = Math.round((subtotal + shipping + tax) * 100) / 100;
    if (Math.abs(calculatedTotal - total) > 0.01) return fail(res, 400, 'Quotation total must equal subtotal plus shipping and tax.');
    if (lineItems.some((item: any) => !item || typeof item.name !== 'string' || !item.name.trim() || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || !Number.isFinite(Number(item.unitPrice)) || Number(item.unitPrice) < 0)) {
      return fail(res, 400, 'Each quotation item needs a name, positive quantity and non-negative unit price.');
    }
    const { data: order, error } = await supabase.from('nfc_orders').select('id,status').eq('id', req.params.id).maybeSingle();
    if (error) return fail(res, 500, 'Unable to load NFC order.');
    if (!order) return fail(res, 404, 'NFC order not found.');
    const { data: previous } = await supabase.from('nfc_quote_revisions').select('revision_number').eq('order_id', order.id).order('revision_number', { ascending: false }).limit(1).maybeSingle();
    const revision = (previous?.revision_number || 0) + 1;
    const { data: quote, error: quoteError } = await supabase.from('nfc_quote_revisions').insert({
      order_id: order.id, revision_number: revision, status: 'sent', line_items: lineItems,
      subtotal, shipping_amount: shipping,
      tax_amount: tax, total_amount: total, terms: text(body.terms, 2000),
      valid_until: body.validUntil || null, sent_at: new Date().toISOString(), created_by: adminActor(req),
    }).select('*').single();
    if (quoteError) return fail(res, 500, 'Unable to save quotation.');
    await supabase.from('nfc_quote_revisions').update({ status: 'superseded' }).eq('order_id', order.id).neq('id', quote.id).eq('status', 'sent');
    await supabase.from('nfc_orders').update({ status: 'quote_prepared', total_amount: total, updated_at: new Date().toISOString() }).eq('id', order.id);
    await supabase.from('nfc_order_events').insert({ order_id: order.id, event_type: 'quote_sent', from_status: order.status, to_status: 'quote_prepared', actor_id: adminActor(req), actor_role: 'admin', metadata: { revision } });
    return res.status(201).json({ quote });
  });

  // CRM is admin-only. Customers never receive lead or supplier data.
  router.get('/admin/nfc/leads', requireAdmin, async (req, res) => {
    const status = text(req.query.status, 60), search = text(req.query.search, 160);
    let query = supabase.from('business_leads').select('*', { count: 'exact' }).order('next_follow_up_at', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }).limit(500);
    if (status) query = query.eq('status', status);
    if (search) query = query.ilike('business_name', `%${search.replace(/[%_]/g, '')}%`);
    const { data, error, count } = await query;
    if (error) return fail(res, 500, 'Unable to load CRM leads.');
    return res.json({ leads: data || [], total: count || 0 });
  });
  router.post('/admin/nfc/leads', requireAdmin, async (req: SessionRequest, res) => {
    const body = req.body || {};
    if (!text(body.business_name, 180)) return fail(res, 400, 'Business name is required.');
    const payload = {
      business_name: text(body.business_name, 180), business_category: text(body.business_category, 120),
      location: text(body.location, 180), contact_person: text(body.contact_person, 160),
      email: text(body.email, 254), phone: text(body.phone, 40), whatsapp: text(body.whatsapp, 40),
      website_url: text(body.website_url, 500), instagram_url: text(body.instagram_url, 500),
      facebook_url: text(body.facebook_url, 500), source: text(body.source, 120),
      assigned_to: text(body.assigned_to, 160), interested_in: text(body.interested_in, 500),
      estimated_quantity: body.estimated_quantity ? Math.max(1, Math.floor(number(body.estimated_quantity, 1))) : null,
      estimated_value: body.estimated_value !== undefined && body.estimated_value !== '' ? Math.max(0, number(body.estimated_value, 0)) : null,
      status: 'new', next_follow_up_at: body.next_follow_up_at || null,
      notes: text(body.notes, 4000), created_by: adminActor(req),
    };
    const { data, error } = await supabase.from('business_leads').insert(payload).select('*').single();
    if (error) return fail(res, 400, 'Unable to create lead.');
    return res.status(201).json({ lead: data });
  });
  router.post('/admin/nfc/leads/import', requireAdmin, async (req: SessionRequest, res) => {
    const rows = Array.isArray(req.body?.leads) ? req.body.leads.slice(0, 500) : [];
    if (!rows.length) return fail(res, 400, 'Provide at least one valid CSV lead row.');
    const payload = rows.map((row: any) => ({
      business_name: text(row.business_name || row.businessName, 180),
      business_category: text(row.business_category || row.category, 120),
      location: text(row.location, 180), contact_person: text(row.contact_person || row.contactPerson, 160),
      email: text(row.email, 254), phone: text(row.phone, 40), whatsapp: text(row.whatsapp, 40),
      website_url: text(row.website_url || row.website, 500), instagram_url: text(row.instagram_url || row.instagram, 500),
      facebook_url: text(row.facebook_url || row.facebook, 500), source: text(row.source || 'CSV import', 120),
      assigned_to: text(row.assigned_to || row.assignedTo, 160), interested_in: text(row.interested_in || row.interestedIn, 500),
      estimated_quantity: row.estimated_quantity ? Math.max(1, Math.floor(number(row.estimated_quantity, 1))) : null,
      estimated_value: row.estimated_value ? Math.max(0, number(row.estimated_value, 0)) : null,
      status: 'new', notes: text(row.notes, 4000), created_by: adminActor(req),
    })).filter((row: any) => row.business_name);
    if (!payload.length) return fail(res, 400, 'CSV must include a business_name column with at least one non-empty value.');
    const { data, error } = await supabase.from('business_leads').insert(payload).select('id');
    if (error) return fail(res, 400, 'Unable to import leads. Check CSV columns and remove duplicate or invalid records.');
    return res.status(201).json({ imported: data?.length || 0 });
  });

  router.patch('/admin/nfc/leads/:id', requireAdmin, async (req, res) => {
    const body = req.body || {}, allowed: Record<string, unknown> = {};
    const fields = ['business_name','business_category','location','contact_person','email','phone','whatsapp','website_url','instagram_url','facebook_url','source','assigned_to','interested_in','estimated_quantity','estimated_value','status','next_follow_up_at','lost_reason','notes'];
    for (const field of fields) if (body[field] !== undefined) allowed[field] = body[field];
    if (allowed.status && !['new','contacted','follow_up_required','interested','meeting_scheduled','demo_completed','negotiation','converted','not_interested','lost'].includes(String(allowed.status))) return fail(res, 400, 'Invalid lead status.');
    allowed.updated_at = new Date().toISOString();
    const { data, error } = await supabase.from('business_leads').update(allowed).eq('id', req.params.id).select('*').maybeSingle();
    if (error) return fail(res, 400, 'Unable to update lead.');
    if (!data) return fail(res, 404, 'Lead not found.');
    return res.json({ lead: data });
  });
  router.post('/admin/nfc/leads/:id/convert', requireAdmin, async (req, res) => {
    const orderId = text(req.body?.orderId, 80);
    if (!uuidLike.test(orderId)) return fail(res, 400, 'Provide a valid NFC order ID to link.');
    const { data: lead, error: leadError } = await supabase.from('business_leads').select('id,status').eq('id', req.params.id).maybeSingle();
    if (leadError) return fail(res, 500, 'Unable to load lead.');
    if (!lead) return fail(res, 404, 'Lead not found.');
    const { data: order, error: orderError } = await supabase.from('nfc_orders').select('id,customer_id,lead_id').eq('id', orderId).maybeSingle();
    if (orderError) return fail(res, 500, 'Unable to load NFC order.');
    if (!order) return fail(res, 404, 'NFC order not found.');
    if (order.lead_id && order.lead_id !== lead.id) return fail(res, 409, 'This NFC order is already linked to another lead.');
    const { error: orderUpdateError } = await supabase.from('nfc_orders').update({ lead_id: lead.id, updated_at: new Date().toISOString() }).eq('id', order.id);
    if (orderUpdateError) return fail(res, 500, 'Unable to link order to lead.');
    const { data, error } = await supabase.from('business_leads').update({
      status: 'converted', converted_order_id: order.id, converted_customer_id: order.customer_id, updated_at: new Date().toISOString(),
    }).eq('id', lead.id).select('*').single();
    if (error) return fail(res, 500, 'Order linked, but lead conversion status could not be saved. Refresh and retry.');
    return res.json({ lead: data, orderId: order.id });
  });

  router.get('/admin/nfc/leads/:id/activities', requireAdmin, async (req, res) => {
    const { data, error } = await supabase.from('lead_activities').select('*').eq('lead_id', req.params.id).order('created_at', { ascending: false }).limit(200);
    if (error) return fail(res, 500, 'Unable to load lead activity.');
    return res.json({ activities: data || [] });
  });
  router.post('/admin/nfc/leads/:id/activities', requireAdmin, async (req: SessionRequest, res) => {
    const body = req.body || {};
    const { data, error } = await supabase.from('lead_activities').insert({
      lead_id: req.params.id, activity_type: ['call','whatsapp','email','meeting','demo','note','status_change','follow_up'].includes(body.activity_type) ? body.activity_type : 'note',
      subject: text(body.subject, 180), details: text(body.details, 4000), outcome: text(body.outcome, 500),
      next_follow_up_at: body.next_follow_up_at || null, performed_by: adminActor(req),
    }).select('*').single();
    if (error) return fail(res, 400, 'Unable to record lead activity.');
    return res.status(201).json({ activity: data });
  });

  router.get('/admin/nfc/suppliers', requireAdmin, async (_req, res) => {
    const { data, error } = await supabase.from('nfc_suppliers').select('*').order('supplier_name');
    if (error) return fail(res, 500, 'Unable to load suppliers.');
    return res.json({ suppliers: data || [] });
  });
  router.post('/admin/nfc/suppliers', requireAdmin, async (req, res) => {
    const body = req.body || {};
    if (!text(body.supplier_name, 180)) return fail(res, 400, 'Supplier name is required.');
    const { data, error } = await supabase.from('nfc_suppliers').insert({
      supplier_name: text(body.supplier_name, 180), contact_person: text(body.contact_person, 160),
      email: text(body.email, 254), phone: text(body.phone, 40), whatsapp: text(body.whatsapp, 40),
      address: text(body.address, 500), product_categories: Array.isArray(body.product_categories) ? body.product_categories.slice(0, 20) : [],
      notes: text(body.notes, 2000),
    }).select('*').single();
    if (error) return fail(res, 400, 'Unable to create supplier.');
    return res.status(201).json({ supplier: data });
  });
  router.patch('/admin/nfc/suppliers/:id', requireAdmin, async (req, res) => {
    const body = req.body || {}, allowed: Record<string, unknown> = {};
    for (const field of ['supplier_name','contact_person','email','phone','whatsapp','address','product_categories','notes','is_active']) if (body[field] !== undefined) allowed[field] = body[field];
    allowed.updated_at = new Date().toISOString();
    const { data, error } = await supabase.from('nfc_suppliers').update(allowed).eq('id', req.params.id).select('*').maybeSingle();
    if (error) return fail(res, 400, 'Unable to update supplier.');
    if (!data) return fail(res, 404, 'Supplier not found.');
    return res.json({ supplier: data });
  });
  router.get('/admin/nfc/supplier-orders', requireAdmin, async (_req, res) => {
    const { data, error } = await supabase.from('nfc_supplier_orders').select('*,nfc_suppliers(supplier_name)').order('created_at', { ascending: false }).limit(500);
    if (error) return fail(res, 500, 'Unable to load supplier orders.');
    return res.json({ supplierOrders: data || [] });
  });
  router.post('/admin/nfc/supplier-orders', requireAdmin, async (req: SessionRequest, res) => {
    const body = req.body || {}, quantity = Math.floor(number(body.quantity, 0)), unitCost = number(body.unit_cost, -1);
    if (!uuidLike.test(text(body.supplier_id, 80)) || quantity < 1 || unitCost < 0) return fail(res, 400, 'Supplier, quantity and valid unit cost are required.');
    const orderNumber = `PO-NFC-${Date.now()}`;
    const { data, error } = await supabase.from('nfc_supplier_orders').insert({
      supplier_id: body.supplier_id, nfc_order_id: uuidLike.test(text(body.nfc_order_id, 80)) ? body.nfc_order_id : null,
      purchase_order_number: orderNumber, status: 'draft',
      ordered_items: Array.isArray(body.ordered_items) ? body.ordered_items.slice(0, 30) : [],
      quantity, unit_cost: unitCost, shipping_cost: Math.max(0, number(body.shipping_cost, 0)),
      other_cost: Math.max(0, number(body.other_cost, 0)),
      total_cost: quantity * unitCost + Math.max(0, number(body.shipping_cost, 0)) + Math.max(0, number(body.other_cost, 0)),
      expected_delivery_at: body.expected_delivery_at || null, notes: text(body.notes, 2000), created_by: adminActor(req),
    }).select('*').single();
    if (error) return fail(res, 400, 'Unable to create supplier purchase order.');
    return res.status(201).json({ supplierOrder: data });
  });

  router.patch('/admin/nfc/supplier-orders/:id', requireAdmin, async (req, res) => {
    const status = text(req.body?.status, 40);
    if (!['draft','placed','confirmed','in_production','shipped','received','cancelled'].includes(status)) return fail(res, 400, 'Invalid supplier purchase order status.');
    const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (status === 'received') update.received_at = new Date().toISOString();
    const { data, error } = await supabase.from('nfc_supplier_orders').update(update).eq('id', req.params.id).select('*').maybeSingle();
    if (error) return fail(res, 400, 'Unable to update supplier purchase order.');
    if (!data) return fail(res, 404, 'Supplier purchase order not found.');
    return res.json({ supplierOrder: data });
  });

  router.get('/admin/nfc/expenses', requireAdmin, async (_req, res) => {
    const { data, error } = await supabase.from('nfc_expenses').select('*').order('incurred_at', { ascending: false }).limit(1000);
    if (error) return fail(res, 500, 'Unable to load expenses.');
    return res.json({ expenses: data || [] });
  });
  router.post('/admin/nfc/expenses', requireAdmin, async (req: SessionRequest, res) => {
    const body = req.body || {}, amount = number(body.amount, -1);
    if (!text(body.description, 240) || amount < 0 || !['materials','manufacturing','shipping','packaging','marketing','refund','miscellaneous'].includes(body.expense_category)) return fail(res, 400, 'Provide a valid expense description, category and amount.');
    const { data, error } = await supabase.from('nfc_expenses').insert({
      nfc_order_id: uuidLike.test(text(body.nfc_order_id, 80)) ? body.nfc_order_id : null,
      supplier_order_id: uuidLike.test(text(body.supplier_order_id, 80)) ? body.supplier_order_id : null,
      expense_category: body.expense_category, description: text(body.description, 240), amount,
      incurred_at: body.incurred_at || new Date().toISOString().slice(0,10),
      reference_number: text(body.reference_number, 100), notes: text(body.notes, 2000), recorded_by: adminActor(req),
    }).select('*').single();
    if (error) return fail(res, 400, 'Unable to record expense.');
    return res.status(201).json({ expense: data });
  });
  router.get('/admin/nfc/finance', requireAdmin, async (_req, res) => {
    const [orders, expenses, supplierOrders] = await Promise.all([
      supabase.from('nfc_orders').select('id,status,payment_status,total_amount,created_at').neq('status','cancelled'),
      supabase.from('nfc_expenses').select('amount,expense_category'),
      supabase.from('nfc_supplier_orders').select('total_cost,status'),
    ]);
    if (orders.error || expenses.error || supplierOrders.error) return fail(res, 500, 'Unable to calculate NFC finance summary.');
    const orderRows = orders.data || [], expenseRows = expenses.data || [], supplierRows = supplierOrders.data || [];
    const revenue = orderRows.filter((row) => row.payment_status === 'paid').reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
    const pending = orderRows.filter((row) => row.payment_status !== 'paid').reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
    const expensesTotal = expenseRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const supplierCost = supplierRows.filter((row) => row.status !== 'cancelled').reduce((sum, row) => sum + Number(row.total_cost || 0), 0);
    return res.json({ finance: { orders: orderRows.length, paidRevenue: revenue, pendingValue: pending, expenses: expensesTotal, supplierCost, estimatedProfit: revenue - expensesTotal } });
  });

  return router;
}
