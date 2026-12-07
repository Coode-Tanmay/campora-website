import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, CreditCard, Loader2, LockKeyhole, Package, ShoppingBag, Sparkles } from 'lucide-react';
import { AuthUser } from '../types';
import { api } from '../services/api';
import { UpiPaymentCard } from './UpiPaymentCard';

interface Props { user: AuthUser | null; onRequireLogin: () => void; }
type Product = { id: string; name: string; slug: string; short_description?: string; description?: string; image_urls?: string[]; base_price: number; min_quantity: number; stock_status: string; };

export const NfcStorefront: React.FC<Props> = ({ user, onRequireLogin }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [orderType, setOrderType] = useState<'direct' | 'quotation'>('direct');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState(user?.whatsapp || '');
  const [reviewUrl, setReviewUrl] = useState('');
  const [requirements, setRequirements] = useState('');
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const selected = useMemo(() => products.filter((p) => (quantities[p.id] || 0) > 0), [products, quantities]);
  const total = selected.reduce((sum, p) => sum + Number(p.base_price) * (quantities[p.id] || 0), 0);

  const load = async () => {
    setLoading(true);
    try { const result = await api.getNfcProducts(); setProducts(result.products || []); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load NFC products.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const placeOrder = async () => {
    setError('');
    if (!user) { onRequireLogin(); return; }
    if (!phone.trim()) { setError('Please enter your WhatsApp/contact number.'); return; }
    if (orderType === 'direct' && selected.length === 0) { setError('Select at least one product for direct checkout.'); return; }
    if (orderType === 'quotation' && !requirements.trim() && selected.length === 0) { setError('Describe what you need or select a product.'); return; }
    setSubmitting(true);
    try {
      const result = await api.createNfcOrder({
        orderType, customerName: user.name, customerEmail: user.email, customerPhone: phone,
        businessName, googleReviewUrl: reviewUrl, requirements,
        items: selected.map((p) => ({ productId: p.id, quantity: quantities[p.id], customization: { businessName, googleReviewUrl: reviewUrl } })),
      });
      setOrder(result.order);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create your NFC order.'); }
    finally { setSubmitting(false); }
  };

  const submitPayment = async (utr: string, screenshotDataUrl: string) => {
    if (!order?.id) return;
    await api.submitNfcPayment(order.id, utr, screenshotDataUrl);
    setOrder({ ...order, status: 'payment_verification', payment_status: 'verification_pending', utr_number: utr });
  };

  if (order?.id && order.order_type === 'direct') {
    return (
      <section className="max-w-5xl mx-auto px-4 py-12 space-y-6">
        <div className="rounded-3xl border border-emerald-500/30 bg-emerald-500/5 p-6 text-center">
          <BadgeCheck className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
          <h1 className="text-2xl font-bold text-white">NFC order created</h1>
          <p className="text-sm text-zinc-400 mt-1">Order {order.order_number} · ₹{Number(order.total_amount).toLocaleString('en-IN')}</p>
          {order.payment_status === 'verification_pending' ? <p className="text-emerald-300 text-sm mt-4">Payment details submitted. Our admin will verify your UTR and screenshot.</p> : <p className="text-zinc-300 text-sm mt-4">Complete your UPI payment and submit the UTR and screenshot below.</p>}
        </div>
        {order.payment_status !== 'verification_pending' && <UpiPaymentCard amount={Number(order.total_amount)} orderId={order.order_number} serviceName="CAMPORA NFC Products" onPaymentSubmitted={(utr, screenshot) => submitPayment(utr, screenshot)} />}
      </section>
    );
  }
  if (order?.id && order.order_type === 'quotation') {
    return (
      <section className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="rounded-3xl border border-[#D4A72C]/30 bg-[#171717] p-8">
          <BadgeCheck className="w-12 h-12 text-[#D4A72C] mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-white">Quotation request received</h1>
          <p className="text-zinc-400 mt-2">Request {order.order_number} is in our admin queue. We'll prepare your customised quote.</p>
          <p className="text-xs text-zinc-500 mt-4">You can view its status in My Account.</p>
        </div>
      </section>
    );
  }

  return (
    <div className="min-h-[70vh] bg-[#0B0B0B] text-white">
      <section className="relative overflow-hidden border-b border-zinc-800 bg-gradient-to-br from-[#171717] via-[#101010] to-[#0B0B0B]">
        <div className="max-w-7xl mx-auto px-4 py-16 sm:py-20">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#D4A72C]/30 bg-[#D4A72C]/10 px-3 py-1 text-xs font-bold text-[#F0D27A]"><Sparkles className="w-3.5 h-3.5" /> NFC & SMART BUSINESS PRODUCTS</span>
            <h1 className="mt-5 text-4xl sm:text-5xl font-black tracking-tight">Make every tap count.</h1>
            <p className="mt-4 max-w-2xl text-zinc-400 leading-relaxed">Turn customer interactions into instant connections with custom NFC review cards, smart stands and digital business products.</p>
            <div className="mt-7 flex flex-wrap gap-3 text-xs text-zinc-300"><span className="rounded-xl bg-zinc-900 px-3 py-2">Tap-to-open experiences</span><span className="rounded-xl bg-zinc-900 px-3 py-2">Custom branding</span><span className="rounded-xl bg-zinc-900 px-3 py-2">Bulk business orders</span></div>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 py-12">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-7">
          <div><p className="text-xs uppercase tracking-widest text-[#D4A72C] font-bold">The catalogue</p><h2 className="text-2xl font-bold mt-1">NFC products</h2><p className="text-sm text-zinc-500 mt-1">Choose products for direct checkout or request a custom quotation.</p></div>
          <div className="flex rounded-xl bg-zinc-900 p-1 border border-zinc-800">
            <button onClick={() => setOrderType('direct')} className={`px-4 py-2 rounded-lg text-xs font-semibold ${orderType === 'direct' ? 'bg-[#D4A72C] text-black' : 'text-zinc-400'}`}>Direct checkout</button>
            <button onClick={() => setOrderType('quotation')} className={`px-4 py-2 rounded-lg text-xs font-semibold ${orderType === 'quotation' ? 'bg-[#D4A72C] text-black' : 'text-zinc-400'}`}>Custom quotation</button>
          </div>
        </div>
        {loading ? <div className="py-16 text-center text-zinc-500"><Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />Loading catalogue…</div> : products.length === 0 ? <div className="rounded-2xl border border-dashed border-zinc-800 p-12 text-center"><Package className="w-8 h-8 text-zinc-600 mx-auto mb-3" /><p className="font-semibold">Products are being prepared</p><p className="text-sm text-zinc-500 mt-1">Please check back soon or request a custom quote.</p></div> : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {products.map((p) => <article key={p.id} className="rounded-2xl border border-zinc-800 bg-[#151515] overflow-hidden hover:border-[#D4A72C]/50 transition-colors">
              <div className="h-48 bg-gradient-to-br from-zinc-800 to-zinc-950 flex items-center justify-center">{p.image_urls?.[0] ? <img src={p.image_urls[0]} alt={p.name} className="w-full h-full object-cover" /> : <Package className="w-12 h-12 text-[#D4A72C]/60" />}</div>
              <div className="p-5">
                <div className="flex items-start justify-between gap-3"><h3 className="font-bold text-lg">{p.name}</h3>{p.stock_status === 'made_to_order' && <span className="text-[10px] bg-blue-500/10 text-blue-300 rounded-full px-2 py-1 whitespace-nowrap">Made to order</span>}</div>
                <p className="text-sm text-zinc-400 mt-2 min-h-10">{p.short_description || p.description || 'Custom NFC product for your business.'}</p>
                <div className="mt-4 flex items-center justify-between"><div><span className="text-xl font-extrabold text-[#F0D27A]">₹{Number(p.base_price).toLocaleString('en-IN')}</span><span className="text-xs text-zinc-500"> / unit</span></div><span className="text-[10px] text-zinc-500">Min. {p.min_quantity}</span></div>
                <div className="mt-4 flex items-center gap-2"><button onClick={() => setQuantities((old) => ({ ...old, [p.id]: Math.max(p.min_quantity, (old[p.id] || 0) - 1) }))} className="h-9 w-9 rounded-lg border border-zinc-700 text-lg">−</button><span className="w-8 text-center text-sm">{quantities[p.id] || 0}</span><button onClick={() => setQuantities((old) => ({ ...old, [p.id]: Math.max(p.min_quantity, (old[p.id] || 0) + 1) }))} className="h-9 w-9 rounded-lg border border-zinc-700 text-lg">+</button><button onClick={() => setQuantities((old) => ({ ...old, [p.id]: old[p.id] ? 0 : p.min_quantity }))} className="ml-auto text-xs text-[#F0D27A] hover:underline">{quantities[p.id] ? 'Remove' : 'Add product'}</button></div>
              </div>
            </article>)}
          </div>
        )}
      </section>

      <section className="max-w-5xl mx-auto px-4 pb-16">
        <div className="rounded-3xl border border-zinc-800 bg-[#151515] p-6 sm:p-8">
          <div className="flex items-center gap-3 mb-6"><ShoppingBag className="w-6 h-6 text-[#D4A72C]" /><div><h2 className="text-xl font-bold">{orderType === 'direct' ? 'Checkout' : 'Request a custom quotation'}</h2><p className="text-xs text-zinc-500">{orderType === 'direct' ? 'Your total is calculated using verified catalogue prices.' : 'Tell us what you need; our team will send a tailored price.'}</p></div></div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="text-xs text-zinc-400">Business / brand name<input value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="mt-1.5 w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-3 text-sm text-white" placeholder="Your business name" /></label>
            <label className="text-xs text-zinc-400">WhatsApp / contact number<input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1.5 w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-3 text-sm text-white" placeholder="+91…" /></label>
            <label className="text-xs text-zinc-400 sm:col-span-2">Google Review URL (optional)<input value={reviewUrl} onChange={(e) => setReviewUrl(e.target.value)} className="mt-1.5 w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-3 text-sm text-white" placeholder="https://g.page/r/…" /></label>
            <label className="text-xs text-zinc-400 sm:col-span-2">Customisation / requirements<textarea value={requirements} onChange={(e) => setRequirements(e.target.value)} rows={3} className="mt-1.5 w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-3 text-sm text-white" placeholder="Brand colours, logo, quantity, delivery location, or anything else…" /></label>
          </div>
          {orderType === 'direct' && <div className="mt-5 rounded-xl bg-zinc-950 border border-zinc-800 p-4 flex items-center justify-between"><span className="text-sm text-zinc-400">{selected.length} product types selected</span><span className="text-xl font-bold text-[#F0D27A]">₹{total.toLocaleString('en-IN')}</span></div>}
          {error && <p role="alert" className="mt-4 text-sm text-red-400">{error}</p>}
          <button disabled={submitting || loading} onClick={placeOrder} className="mt-6 w-full rounded-xl bg-[#D4A72C] hover:bg-[#E5B93F] disabled:opacity-50 text-black font-extrabold py-3.5 flex items-center justify-center gap-2">{submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : orderType === 'direct' ? <CreditCard className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}{user ? (orderType === 'direct' ? 'Create order & continue to UPI' : 'Submit quotation request') : 'Sign in to continue'}{!user && <LockKeyhole className="w-4 h-4" />}</button>
          <p className="text-[11px] text-zinc-600 text-center mt-3">Manual UPI verification · Your payment is checked by CAMPORA before production begins</p>
        </div>
      </section>
    </div>
  );
};
