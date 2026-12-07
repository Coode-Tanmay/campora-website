import React, { useEffect, useState } from 'react';
import { Activity, Boxes, BriefcaseBusiness, Building2, CircleDollarSign, ClipboardList, Loader2, Package, Plus, RefreshCw, Truck } from 'lucide-react';
import { api } from '../services/api';

type Tab = 'orders' | 'products' | 'leads' | 'suppliers' | 'finance';
const money = (n: unknown) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const inputClass = 'w-full rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white placeholder:text-zinc-600';
const buttonClass = 'rounded-lg bg-amber-400 px-4 py-2.5 text-xs font-bold text-black hover:bg-amber-300 disabled:opacity-50';
const parseCsv = (source: string) => {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '"' && quoted && source[i + 1] === '"') { cell += '"'; i += 1; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((ch === '\\n' || ch === '\\r') && !quoted) {
      if (ch === '\\r' && source[i + 1] === '\\n') i += 1;
      row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  const headers = (rows.shift() || []).map((h) => h.trim().toLowerCase().replace(/[\\s-]+/g, '_'));
  return rows.map((values) => Object.fromEntries(headers.map((header, i) => [header, values[i] || ''])));
};
const downloadCsv = (rows: any[]) => {
  const fields = ['business_name','business_category','location','contact_person','email','phone','whatsapp','source','interested_in','estimated_quantity','status','next_follow_up_at','notes'];
  const escape = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [fields.join(','), ...rows.map((row) => fields.map((field) => escape(row[field])).join(','))].join('\\r\\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'campora-business-leads.csv'; link.click(); URL.revokeObjectURL(url);
};

export const AdminNfcPanel: React.FC = () => {
  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [leadSearch, setLeadSearch] = useState('');
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [finance, setFinance] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [product, setProduct] = useState({ name: '', slug: '', short_description: '', image_url: '', base_price: '', min_quantity: '1', stock_status: 'made_to_order', is_active: false });
  const [lead, setLead] = useState({ business_name: '', business_category: '', location: '', contact_person: '', phone: '', whatsapp: '', interested_in: '', estimated_quantity: '', next_follow_up_at: '', notes: '' });
  const [supplier, setSupplier] = useState({ supplier_name: '', contact_person: '', phone: '', whatsapp: '', address: '', notes: '' });
  const [purchaseOrder, setPurchaseOrder] = useState({ supplier_id: '', quantity: '1', unit_cost: '', shipping_cost: '0', other_cost: '0', notes: '', expected_delivery_at: '' });
  const [expense, setExpense] = useState({ description: '', expense_category: 'miscellaneous', amount: '', incurred_at: new Date().toISOString().slice(0,10), notes: '' });
  const [quote, setQuote] = useState<Record<string,string>>({});
  const [proof, setProof] = useState<{url:string|null;utr:string|null}|null>(null);

  const refresh = async () => {
    setLoading(true);
    const [o,p,l,s,po,e,f] = await Promise.all([
      api.getAdminNfcOrders().catch(() => ({orders:[]})),
      api.getAdminNfcProducts().catch(() => ({products:[]})),
      api.getAdminNfcLeads().catch(() => ({leads:[]})),
      api.getAdminNfcSuppliers().catch(() => ({suppliers:[]})),
      api.getAdminNfcSupplierOrders().catch(() => ({supplierOrders:[]})),
      api.getAdminNfcExpenses().catch(() => ({expenses:[]})),
      api.getAdminNfcFinance().catch(() => ({finance:{}})),
    ]);
    setOrders(o.orders || []); setProducts(p.products || []); setLeads(l.leads || []);
    setSuppliers(s.suppliers || []); setSupplierOrders(po.supplierOrders || []);
    setExpenses(e.expenses || []); setFinance(f.finance || {});
    setLoading(false);
  };
  useEffect(() => { void refresh(); }, []);

  const run = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true); setMessage('');
    try { await fn(); setMessage(success); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Action failed.'); }
    finally { setBusy(false); }
  };

  const tabs: {id:Tab;label:string;icon:React.ReactNode}[] = [
    {id:'orders',label:'NFC Orders',icon:<ClipboardList className="w-4 h-4"/>},
    {id:'products',label:'Products',icon:<Package className="w-4 h-4"/>},
    {id:'leads',label:'Business CRM',icon:<BriefcaseBusiness className="w-4 h-4"/>},
    {id:'suppliers',label:'Suppliers',icon:<Truck className="w-4 h-4"/>},
    {id:'finance',label:'Finance',icon:<CircleDollarSign className="w-4 h-4"/>},
  ];

  return <section className="max-w-7xl mx-auto space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-[10px] uppercase tracking-[.2em] text-amber-300 font-bold">New business vertical</p><h2 className="text-2xl font-black text-white">NFC Products & CRM</h2><p className="text-xs text-zinc-500 mt-1">Separate operations for physical NFC products and business leads.</p></div>
      <button onClick={() => void refresh()} className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5"/> Refresh</button>
    </div>
    <div className="flex flex-wrap gap-2 border-b border-zinc-800 pb-3">{tabs.map(t=><button key={t.id} onClick={()=>setTab(t.id)} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${tab===t.id?'bg-amber-400 text-black':'bg-zinc-900 text-zinc-400 hover:text-white'}`}>{t.icon}{t.label}</button>)}</div>
    {message && <div role="status" className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-xs text-zinc-200">{message}</div>}
    {loading ? <div className="py-20 text-center text-zinc-500"><Loader2 className="w-6 h-6 animate-spin mx-auto mb-2"/>Loading NFC operations…</div> : <>
      {tab==='orders' && <div className="space-y-3">
        <h3 className="font-bold text-white">Customer orders & quotation requests ({orders.length})</h3>
        {orders.length===0 ? <p className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">No NFC orders yet. Add and activate products to open the storefront.</p> : orders.map(o=><article key={o.id} className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold text-white">{o.order_number} · {o.customer_name}</p><p className="text-xs text-zinc-500">{o.business_name || 'Business not specified'} · {o.customer_phone} · {new Date(o.created_at).toLocaleString()}</p><p className="text-xs text-zinc-400 mt-1">{o.order_type} · {o.status} · payment: {o.payment_status}</p></div><div className="text-right"><p className="text-lg font-black text-amber-300">{money(o.total_amount)}</p><p className="text-[10px] text-zinc-500">{o.nfc_order_items?.length || 0} item lines</p></div></div>
          {o.customer_notes && <p className="text-xs text-zinc-400 whitespace-pre-wrap">{o.customer_notes}</p>}
          {o.utr_number && <p className="text-xs text-zinc-300">UTR: <span className="font-mono">{o.utr_number}</span> <button onClick={async()=>{try{const p=await api.getAdminNfcPaymentProof(o.id);setProof({url:p.screenshotUrl,utr:p.utrNumber});}catch(e){setMessage('Could not load payment proof.');}}} className="ml-2 text-amber-300 underline">View screenshot</button></p>}
          <div className="flex flex-wrap gap-2 items-center"><select aria-label="Update NFC order status" defaultValue={o.status} onChange={(e)=>void run(()=>api.updateAdminNfcOrderStatus(o.id,e.target.value),'Order status updated.')} className="rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white">{['awaiting_payment','payment_verification','in_production','quality_check','ready_to_dispatch','dispatched','delivered','cancelled','rejected'].map(s=><option key={s} value={s}>{s.replaceAll('_',' ')}</option>)}</select>
          {o.payment_status==='verification_pending' && <><button onClick={()=>void run(()=>api.verifyAdminNfcPayment(o.id,'confirm'),'Payment verified.')} className="px-3 py-2 rounded-lg bg-emerald-500 text-black text-xs font-bold">Confirm payment</button><button onClick={()=>void run(()=>api.verifyAdminNfcPayment(o.id,'reject','Please recheck your UTR and payment screenshot.'),'Payment rejected.')} className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-semibold">Reject proof</button></>}
          {o.order_type==='quotation' && <div className="flex flex-wrap gap-2"><input aria-label="Quote total" placeholder="Quote total ₹" value={quote[o.id]||''} onChange={e=>setQuote(v=>({...v,[o.id]:e.target.value}))} className="w-28 rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white"/><button disabled={busy||!quote[o.id]||Number(quote[o.id])<0} onClick={()=>void run(()=>api.createAdminNfcQuote(o.id,{totalAmount:Number(quote[o.id]),subtotal:Number(quote[o.id]),lineItems:[{description:'Custom NFC product quotation',quantity:1,unitPrice:Number(quote[o.id])}]}),'Quotation sent to customer.')} className={buttonClass}>Send quotation</button></div>}</div>
        </article>)}
      </div>}
      {tab==='products' && <div className="grid lg:grid-cols-[1fr_1.2fr] gap-5">
        <form className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3" onSubmit={e=>{e.preventDefault();void run(()=>api.saveAdminNfcProduct({...product,image_urls:product.image_url?[product.image_url]:[],base_price:Number(product.base_price),min_quantity:Number(product.min_quantity),display_order:products.length, is_active:product.is_active}), 'Product saved.');setProduct({name:'',slug:'',short_description:'',image_url:'',base_price:'',min_quantity:'1',stock_status:'made_to_order',is_active:false});}}>
          <h3 className="font-bold text-white flex items-center gap-2"><Plus className="w-4 h-4 text-amber-300"/> Add catalogue product</h3>
          <input required placeholder="Product name" value={product.name} onChange={e=>setProduct(v=>({...v,name:e.target.value,slug:v.slug || e.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-')}))} className={inputClass}/>
          <input required placeholder="Unique slug" value={product.slug} onChange={e=>setProduct(v=>({...v,slug:e.target.value}))} className={inputClass}/>
          <textarea placeholder="Short description" value={product.short_description} onChange={e=>setProduct(v=>({...v,short_description:e.target.value}))} className={inputClass}/>
          <input type="url" placeholder="Product image URL (optional)" value={product.image_url} onChange={e=>setProduct(v=>({...v,image_url:e.target.value}))} className={inputClass}/>
          <div className="grid grid-cols-2 gap-2"><input required type="number" min="0" step=".01" placeholder="Price ₹" value={product.base_price} onChange={e=>setProduct(v=>({...v,base_price:e.target.value}))} className={inputClass}/><input required type="number" min="1" placeholder="Minimum qty" value={product.min_quantity} onChange={e=>setProduct(v=>({...v,min_quantity:e.target.value}))} className={inputClass}/></div>
          <select value={product.stock_status} onChange={e=>setProduct(v=>({...v,stock_status:e.target.value}))} className={inputClass}><option value="made_to_order">Made to order</option><option value="in_stock">In stock</option><option value="out_of_stock">Out of stock</option></select>
          <label className="flex items-center gap-2 text-xs text-zinc-300"><input type="checkbox" checked={product.is_active} onChange={e=>setProduct(v=>({...v,is_active:e.target.checked}))}/> Publish on storefront</label>
          <button disabled={busy} className={buttonClass}>Save product</button>
        </form>
        <div className="space-y-2"><h3 className="font-bold text-white">Catalogue ({products.length})</h3>{products.map(p=><div key={p.id} className="rounded-xl border border-zinc-800 bg-zinc-900 p-3 flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-white">{p.name}</p><p className="text-xs text-zinc-500">{money(p.base_price)} · min {p.min_quantity} · {p.stock_status} · {p.is_active?'Published':'Hidden'}</p></div><div className="flex gap-2"><button onClick={()=>{const value=window.prompt('Enter the new unit price in INR:',String(p.base_price));if(value===null||!Number.isFinite(Number(value))||Number(value)<0)return;void run(()=>api.saveAdminNfcProduct({base_price:Number(value)},p.id),'Product price updated.');}} className="text-xs text-amber-300 hover:underline">Edit price</button><button onClick={()=>void run(()=>api.saveAdminNfcProduct({is_active:!p.is_active},p.id),p.is_active?'Product hidden.':'Product published.')} className="text-xs text-zinc-300 hover:underline">{p.is_active?'Hide':'Publish'}</button><button onClick={()=>void run(()=>api.archiveAdminNfcProduct(p.id),'Product archived.')} className="text-xs text-red-300 hover:underline">Archive</button></div></div>)}</div>
      </div>}
      {tab==='leads' && <div className="grid lg:grid-cols-[.8fr_1.2fr] gap-5">
        <form className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3" onSubmit={e=>{e.preventDefault();void run(()=>api.createAdminNfcLead(lead),'Lead added to CRM.');setLead({business_name:'',business_category:'',location:'',contact_person:'',phone:'',whatsapp:'',interested_in:'',estimated_quantity:'',next_follow_up_at:'',notes:''});}}>
          <h3 className="font-bold text-white flex items-center gap-2"><Plus className="w-4 h-4 text-amber-300"/> Add business lead</h3>
          {(['business_name','business_category','location','contact_person','phone','whatsapp','interested_in','estimated_quantity'] as const).map(k=><input key={k} required={k==='business_name'} type={k==='estimated_quantity'?'number':'text'} placeholder={k.replaceAll('_',' ')} value={lead[k]} onChange={e=>setLead(v=>({...v,[k]:e.target.value}))} className={inputClass}/>)}
          <label className="block text-xs text-zinc-500">Next follow-up<input type="datetime-local" value={lead.next_follow_up_at} onChange={e=>setLead(v=>({...v,next_follow_up_at:e.target.value}))} className={inputClass}/></label>
          <textarea placeholder="Notes" value={lead.notes} onChange={e=>setLead(v=>({...v,notes:e.target.value}))} className={inputClass}/>
          <button disabled={busy} className={buttonClass}>Save lead</button>
        </form>
        <div className="space-y-2">
          <div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-bold text-white">Lead pipeline ({leads.length})</h3><div className="flex gap-2"><button onClick={()=>downloadCsv(leads)} className="rounded-lg border border-zinc-700 px-3 py-2 text-[11px] text-zinc-300">Export CSV</button><label className="rounded-lg border border-zinc-700 px-3 py-2 text-[11px] text-zinc-300 cursor-pointer">Import CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{const rows=parseCsv(await file.text());const result=await api.importAdminNfcLeads(rows);setMessage(`Imported ${result.imported} leads.`);await refresh();}catch(err){setMessage(err instanceof Error?err.message:'CSV import failed.');}finally{e.target.value='';}}}/></label></div></div>
          <div className="flex gap-2"><input value={leadSearch} onChange={e=>setLeadSearch(e.target.value)} placeholder="Search business name" className={inputClass}/><button onClick={async()=>{const r=await api.getAdminNfcLeads({search:leadSearch});setLeads(r.leads||[]);}} className="rounded-lg border border-zinc-700 px-3 text-xs">Search</button><button onClick={()=>{setLeadSearch('');void refresh();}} className="rounded-lg border border-zinc-700 px-3 text-xs">Clear</button></div>
          {leads.map(l=><article key={l.id} className="rounded-xl border border-zinc-800 bg-zinc-900 p-3"><div className="flex justify-between gap-3"><div><p className="font-semibold text-white">{l.business_name}</p><p className="text-xs text-zinc-500">{l.business_category} · {l.location} · {l.phone || l.whatsapp}</p><p className="text-xs text-zinc-400 mt-1">{l.interested_in}</p></div><select value={l.status} onChange={e=>void run(()=>api.updateAdminNfcLead(l.id,{status:e.target.value}),'Lead status updated.')} className="h-fit max-w-40 rounded-lg bg-zinc-950 border border-zinc-700 px-2 py-2 text-[11px] text-white">{['new','contacted','follow_up_required','interested','meeting_scheduled','demo_completed','negotiation','converted','not_interested','lost'].map(s=><option key={s} value={s}>{s.replaceAll('_',' ')}</option>)}</select></div>{l.next_follow_up_at&&<p className="text-[10px] text-amber-300 mt-2">Follow up: {new Date(l.next_follow_up_at).toLocaleString()}</p>}<div className="flex flex-wrap gap-3 mt-2"><button onClick={()=>{const orderNumber=window.prompt(`Enter the NFC order number to convert this lead (available: ${orders.map(o=>o.order_number).join(', ')}):`);if(!orderNumber)return;const match=orders.find(o=>o.order_number.toLowerCase()===orderNumber.trim().toLowerCase());if(!match){setMessage('NFC order number not found.');return;}void run(()=>api.convertAdminNfcLead(l.id,match.id),'Lead converted and linked to NFC order.');}} className="text-[11px] text-emerald-300 underline">Convert / link order</button><button onClick={async()=>{const note=window.prompt('Add a note or interaction for this lead:');if(!note?.trim())return;try{await api.addAdminNfcLeadActivity(l.id,{activity_type:'note',subject:'CRM note',details:note});setMessage('Lead activity saved.');}catch(err){setMessage(err instanceof Error?err.message:'Could not save lead activity.');}}} className="text-[11px] text-amber-300 underline">Log interaction / note</button></div></article>)}
        </div>
      </div>}
      {tab==='suppliers' && <div className="grid lg:grid-cols-2 gap-5">
        <form className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3" onSubmit={e=>{e.preventDefault();void run(()=>api.createAdminNfcSupplier(supplier),'Supplier saved.');setSupplier({supplier_name:'',contact_person:'',phone:'',whatsapp:'',address:'',notes:''});}}>
          <h3 className="font-bold text-white flex items-center gap-2"><Building2 className="w-4 h-4 text-amber-300"/> Add supplier</h3>
          {(['supplier_name','contact_person','phone','whatsapp','address'] as const).map(k=><input key={k} required={k==='supplier_name'} placeholder={k.replaceAll('_',' ')} value={supplier[k]} onChange={e=>setSupplier(v=>({...v,[k]:e.target.value}))} className={inputClass}/>)}
          <textarea placeholder="Notes" value={supplier.notes} onChange={e=>setSupplier(v=>({...v,notes:e.target.value}))} className={inputClass}/>
          <button disabled={busy} className={buttonClass}>Save supplier</button>
          <div className="pt-3 space-y-2"><h4 className="text-sm font-semibold">Supplier directory ({suppliers.length})</h4>{suppliers.map(s=><p key={s.id} className="text-xs text-zinc-400 border-b border-zinc-800 py-2">{s.supplier_name} · {s.phone}</p>)}</div>
        </form>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
          <h3 className="font-bold text-white">Create supplier purchase order</h3>
          <form className="space-y-2" onSubmit={e=>{e.preventDefault();void run(()=>api.createAdminNfcSupplierOrder({...purchaseOrder,quantity:Number(purchaseOrder.quantity),unit_cost:Number(purchaseOrder.unit_cost),shipping_cost:Number(purchaseOrder.shipping_cost),other_cost:Number(purchaseOrder.other_cost)}),'Purchase order created.');setPurchaseOrder({supplier_id:'',quantity:'1',unit_cost:'',shipping_cost:'0',other_cost:'0',notes:'',expected_delivery_at:''});}}>
            <select required value={purchaseOrder.supplier_id} onChange={e=>setPurchaseOrder(v=>({...v,supplier_id:e.target.value}))} className={inputClass}><option value="">Select supplier</option>{suppliers.filter(s=>s.is_active).map(s=><option key={s.id} value={s.id}>{s.supplier_name}</option>)}</select>
            <div className="grid grid-cols-2 gap-2"><input required type="number" min="1" value={purchaseOrder.quantity} onChange={e=>setPurchaseOrder(v=>({...v,quantity:e.target.value}))} placeholder="Quantity" className={inputClass}/><input required type="number" min="0" step=".01" value={purchaseOrder.unit_cost} onChange={e=>setPurchaseOrder(v=>({...v,unit_cost:e.target.value}))} placeholder="Unit cost ₹" className={inputClass}/><input type="number" min="0" step=".01" value={purchaseOrder.shipping_cost} onChange={e=>setPurchaseOrder(v=>({...v,shipping_cost:e.target.value}))} placeholder="Shipping ₹" className={inputClass}/><input type="number" min="0" step=".01" value={purchaseOrder.other_cost} onChange={e=>setPurchaseOrder(v=>({...v,other_cost:e.target.value}))} placeholder="Other cost ₹" className={inputClass}/></div>
            <input type="datetime-local" value={purchaseOrder.expected_delivery_at} onChange={e=>setPurchaseOrder(v=>({...v,expected_delivery_at:e.target.value}))} className={inputClass}/>
            <textarea value={purchaseOrder.notes} onChange={e=>setPurchaseOrder(v=>({...v,notes:e.target.value}))} placeholder="Purchase order notes" className={inputClass}/>
            <button disabled={busy||!purchaseOrder.supplier_id||!purchaseOrder.unit_cost} className={buttonClass}>Create purchase order</button>
          </form>
          <h3 className="font-bold text-white pt-3">Supplier purchase orders ({supplierOrders.length})</h3>
          {supplierOrders.map(po=><div key={po.id} className="border-b border-zinc-800 py-2 text-xs flex justify-between items-center gap-3"><div><p className="text-white font-semibold">{po.purchase_order_number}</p><p className="text-zinc-500">{money(po.total_cost)} · expected {po.expected_delivery_at ? new Date(po.expected_delivery_at).toLocaleDateString() : 'not set'}</p></div><select value={po.status} onChange={e=>void run(()=>api.updateAdminNfcSupplierOrder(po.id,e.target.value),'Purchase order status updated.')} className="rounded-lg bg-zinc-950 border border-zinc-700 px-2 py-2 text-[11px] text-white">{['draft','placed','confirmed','in_production','shipped','received','cancelled'].map(s=><option key={s} value={s}>{s.replaceAll('_',' ')}</option>)}</select></div>)}
        </div>
      </div>}
      {tab==='finance' && <div className="space-y-5">
        <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-3">{[['Paid revenue',finance.paidRevenue],['Pending value',finance.pendingValue],['Expenses',finance.expenses],['Supplier costs',finance.supplierCost],['Estimated profit',finance.estimatedProfit]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"><p className="text-xs text-zinc-500">{label}</p><p className="text-xl font-black text-white mt-2">{money(value)}</p></div>)}</div>
        <form className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 grid sm:grid-cols-2 gap-3" onSubmit={e=>{e.preventDefault();void run(()=>api.createAdminNfcExpense({...expense,amount:Number(expense.amount)}),'Expense recorded.');setExpense({description:'',expense_category:'miscellaneous',amount:'',incurred_at:new Date().toISOString().slice(0,10),notes:''});}}>
          <h3 className="sm:col-span-2 font-bold text-white flex items-center gap-2"><Activity className="w-4 h-4 text-amber-300"/> Record NFC expense</h3>
          <input required placeholder="Description" value={expense.description} onChange={e=>setExpense(v=>({...v,description:e.target.value}))} className={inputClass}/>
          <input required type="number" min="0" step=".01" placeholder="Amount ₹" value={expense.amount} onChange={e=>setExpense(v=>({...v,amount:e.target.value}))} className={inputClass}/>
          <select value={expense.expense_category} onChange={e=>setExpense(v=>({...v,expense_category:e.target.value}))} className={inputClass}>{['materials','manufacturing','shipping','packaging','marketing','refund','miscellaneous'].map(c=><option key={c}>{c}</option>)}</select>
          <input type="date" value={expense.incurred_at} onChange={e=>setExpense(v=>({...v,incurred_at:e.target.value}))} className={inputClass}/>
          <button disabled={busy} className={buttonClass}>Save expense</button>
        </form>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"><h3 className="font-bold text-white mb-2">Recent expenses</h3>{expenses.slice(0,20).map(x=><p key={x.id} className="border-b border-zinc-800 py-2 text-xs text-zinc-400">{x.incurred_at} · {x.description} · {money(x.amount)}</p>)}</div>
      </div>}
    </>}
    {proof && <div className="fixed inset-0 z-[80] bg-black/80 p-4 flex items-center justify-center" onClick={()=>setProof(null)}><div className="max-w-xl w-full rounded-2xl bg-zinc-900 border border-zinc-700 p-4" onClick={e=>e.stopPropagation()}><div className="flex justify-between mb-3"><h3 className="font-bold">Payment proof · UTR {proof.utr}</h3><button onClick={()=>setProof(null)} className="text-zinc-400">Close</button></div>{proof.url?<img src={proof.url} alt="NFC payment proof" className="max-h-[70vh] mx-auto object-contain"/>:<p className="text-sm text-zinc-500">No screenshot was attached.</p>}</div></div>}
  </section>;
};
