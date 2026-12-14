const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { createRequire } = require('module');
const { invoiceFixture } = require('../../../tests/invoiceFixture.cjs');
const { models, route, invoke } = require('../../../tests/financeFixture.cjs');
const { createInteriorFinance } = require('../../utils/interiorFinance');
const { generateHTMLInvoice } = require('../../utils/htmlGenerator');
const root = path.resolve(__dirname, '../../../..');
const sale = () => ({ id: 1, is_test: 0, faktur: 'NON_FAKTUR', pakai_ppn: 0, nama_customer: 'Customer',
  items: [{ id: 1, penjualan_interior_id: 1, qty: 3, harga_satuan: 100, subtotal: 300 }] });
const shipment = (id, parent = 1) => ({ id, penjualan_interior_id: parent, items: [{ qty_kirim: 1, item: sale().items[0] }] });

test.each([{ids:[]},{ids:[true]},{ids:[0]},{ids:[-1]},{ids:[1.5]},{ids:['bad']}])('invalid shipment selection rejected before numbering: %j', async ({ids}) => {
  const f=invoiceFixture(root,'penjualanInterior');
  const r=await f.call('post','/:id/invoice',{tanggal:'2026-11-01',surat_jalan_ids:ids});
  expect(r.status).toBe(400);expect(r.numbers).toBe(0);expect(f.writes).toHaveLength(0);
});

test('duplicate selection, unknown shipment and wrong-project shipment never create an invoice', async () => {
  for (const [ids, rows, status] of [[[1,1],[shipment(1)],400], [[99],[],422], [[1],[shipment(1,2)],422], [[1],[{id:1,penjualan_interior_id:1,items:[]}],422]]) {
    const f = invoiceFixture(root,'penjualanInterior'); f.models.SuratJalanInterior.findAll = async () => rows;
    const response = await f.call('post','/:id/invoice',{tanggal:'2026-11-01',surat_jalan_ids:ids});
    expect(response.status).toBe(status); expect(f.writes).toHaveLength(0); expect(response.numbers).toBe(0);
  }
});

test('concurrent Interior issuance serializes reference check and creates one invoice', async () => {
  const f = invoiceFixture(root,'penjualanInterior');
  f.models.InvoiceInterior.findAll = async () => f.writes.filter(row => row.model === 'InvoiceInterior');
  const body = {tanggal:'2026-11-01',surat_jalan_ids:[1]};
  const results = await Promise.all([f.call('post','/:id/invoice',body),f.call('post','/:id/invoice',body)]);
  expect(results.map(row=>row.status).sort()).toEqual([201,409]);
  expect(f.writes.filter(row=>row.model==='InvoiceInterior')).toHaveLength(1);
  expect(results.at(-1).numbers).toBe(1);
});

test('distinct shipments cannot overbill the same project item', async () => {
  const f=invoiceFixture(root,'penjualanInterior');
  f.models.SuratJalanInterior.findAll=async()=>[1,2].map(id=>({id,penjualan_interior_id:1,items:[{qty_kirim:1,item:{...sale().items[0],qty:1,subtotal:100}}]}));
  const response=await f.call('post','/:id/invoice',{tanggal:'2026-11-01',surat_jalan_ids:[1,2]});
  expect(response.status).toBe(422);expect(response.numbers).toBe(0);expect(f.writes).toHaveLength(0);
});

test('legacy TEST invoices cap combined shipment quantity at the ordered quantity instead of breaking all test reports', async () => {
  const m = models();
  const item = { id: 44, penjualan_interior_id: 31, qty: 100, harga_satuan: 10, subtotal: 1000 };
  const parent = { id: 31, is_test: 1, faktur: 'NON_FAKTUR', pakai_ppn: 0, items: [item] };
  m.SuratJalanInterior.findAll = async () => [
    { id: 37, penjualan_interior_id: 31, items: [{ qty_kirim: 50, item }] },
    { id: 38, penjualan_interior_id: 31, items: [{ qty_kirim: 52, item }] },
  ];
  const invoice = { id: 14, penjualan_interior_id: 31, surat_jalan_ids: '[37,38]', penjualan: parent };
  expect(await createInteriorFinance(m).invoiceInteriorAmount(invoice)).toMatchObject({ subtotal: 1000, total: 1000, ppn: 0 });
});

test('concurrent Offline issuance cannot create a second full-project invoice', async () => {
  const f=invoiceFixture(root,'penjualanOffline');
  f.models.Invoice.findOne=async()=>f.writes.find(row=>row.model==='Invoice')||null;
  const results=await Promise.all([f.call('post','/:id/invoice',{tanggal:'2026-11-01'}),f.call('post','/:id/invoice',{tanggal:'2026-11-02'})]);
  expect(results.map(row=>row.status).sort()).toEqual([201,409]);
  expect(f.writes.filter(row=>row.model==='Invoice')).toHaveLength(1);
});

test('issued Offline values reject edits while identical-item metadata edits preserve item IDs', async () => {
  const f=invoiceFixture(root,'penjualanOffline'),original={id:77,barang_id:'A',qty:1,harga_satuan:100,subtotal:100};
  f.models.Invoice.findOne=async()=>({id:1});f.models.PenjualanOfflineItem.findAll=async()=>[original];
  const parent=await f.models.PenjualanOffline.findByPk(1);let updates=0;parent.update=async()=>{updates++;};
  f.models.PenjualanOfflineItem.destroy=jest.fn();
  expect((await f.call('put','/:id',{items:[{...original,harga_satuan:200}]})).status).toBe(409);
  expect(updates).toBe(0);
  expect((await f.call('put','/:id',{items:[original],no_po:'Changed label'})).status).toBe(200);
  expect(updates).toBe(1);expect(f.models.PenjualanOfflineItem.destroy).not.toHaveBeenCalled();
});

test('issued Sub-Invoice terms are locked; ordinary Proforma remains editable', async () => {
  const f=invoiceFixture(root,'penjualanInterior');Object.assign(f.proforma,{penjualan:sale(),terms:'[{"tipe":"DP","jumlah":90}]',nomor_sub_invoice:'SUB-1'});
  f.models.ProformaInvoice.findOne=async()=>f.proforma;
  expect((await f.call('patch','/:id/proforma/:proformaId',{terms:[{tipe:'DP',jumlah:30}]})).status).toBe(409);
  expect(JSON.parse(f.proforma.terms)[0].jumlah).toBe(90);
  expect((await f.call('patch','/:id/proforma/:proformaId',{catatan:'Label'})).status).toBe(200);
  f.proforma.nomor_sub_invoice=null;
  expect((await f.call('patch','/:id/proforma/:proformaId',{terms:[{tipe:'DP',jumlah:30}]})).status).toBe(200);
});

test('concurrent Sub-Invoice issuance uses one number and reprints the same document', async () => {
  const f=invoiceFixture(root,'dokumen');
  const results=await Promise.all([f.call('get','/proforma/:id/sub-invoice/print'),f.call('get','/proforma/:id/sub-invoice/print')]);
  expect(results.map(row=>row.status)).toEqual([200,200]);
  expect(f.writes.filter(row=>row.nomor_sub_invoice)).toHaveLength(1);
  expect(results.at(-1).numbers).toBe(1);
});

test('legacy Offline copies preserve original recognition and additive periods', async () => {
  const m=models(),p={...sale(),items:[{qty:1,harga_satuan:1000,subtotal:1000}]};
  m.Invoice.findAll=async()=>['2026-10-01','2026-11-01'].map((tanggal,i)=>({id:i+1,penjualan_offline_id:1,tanggal,ppn_persen:0,nomor_invoice:'INV-'+i,penjualan:p}));
  const read=async(from,to)=>(await invoke(route('keuangan',m),'/workspace',{sumber:'OFFLINE',from,to})).summary.sales;
  expect(await read('2026-10-01','2026-10-31')).toBe(1000);
  expect(await read('2026-11-01','2026-11-30')).toBe(0);
  expect(await read('2026-10-01','2026-11-30')).toBe(1000);
});

test('duplicate IDs are normalized identically in individual and batch reads; empty/missing SJ fail explicitly', async () => {
  const m=models(),p=sale();m.SuratJalanInterior.findAll=async()=>[shipment(1),shipment(2)];
  const f=createInteriorFinance(m),inv={id:1,penjualan_interior_id:1,surat_jalan_ids:'[1,1]',penjualan:p};
  expect((await f.invoiceInteriorAmount(inv)).total).toBe(100);
  expect((await(await f.prepareInvoiceAmounts([inv,{...inv,id:2,surat_jalan_ids:'[2]'}]))(inv)).total).toBe(100);
  await expect(f.invoiceInteriorAmount({...inv,surat_jalan_ids:'[99]'})).rejects.toMatchObject({status:422});
  m.SuratJalanInterior.findAll=async()=>[{id:1,items:[]}];
  await expect(f.invoiceInteriorAmount(inv)).rejects.toMatchObject({status:422});
});

test('partial cost allocation conserves whole-project fees in 100 partitions', async () => {
  for(let fee=1;fee<=100;fee++){
    const m=models(),p={...sale(),biaya_kirim:fee,biaya_assembly:101-fee};
    const invoices=[1,2,3].map(id=>({id,penjualan_interior_id:1,surat_jalan_ids:JSON.stringify([id]),penjualan:p}));
    m.SuratJalanInterior.findAll=async()=>[1,2,3].map(id=>shipment(id));
    m.InvoiceInterior.findAll=async()=>invoices;
    const finance=createInteriorFinance(m),read=await finance.prepareInvoiceAmounts([...invoices].reverse());
    const values=invoices.map(inv=>read(inv));
    expect(values.reduce((sum,row)=>sum+row.total,0)).toBe(401);
    expect((await finance.invoiceInteriorAmount(invoices[2])).total).toBe(values[2].total);
  }
});

test('print and email use the same allocated remainder as ledger', async () => {
  const f=invoiceFixture(root,'dokumen',{imports:{'../utils/htmlGenerator':{generateHTMLInvoice},'../utils/htmlToPdf':{htmlToPdf:async html=>{expect(html).toContain('Rp 101');return Buffer.from('fixture');}},'../utils/mailer':{sendDocumentEmail:async()=>{}}}});
  const p={...sale(),biaya_kirim:1};const invoices=[1,2,3].map(id=>({id,penjualan_interior_id:1,nomor_invoice:'INV-'+id,tanggal:'2026-11-01',surat_jalan_ids:JSON.stringify([id]),penjualan:p}));
  f.models.InvoiceInterior.findByPk=async()=>({toJSON:()=>invoices[1]});f.models.InvoiceInterior.findAll=async()=>invoices;
  f.models.SuratJalanInterior.findAll=async options=>{const id=options.where.id;const ids=Array.isArray(id)?id:Object.getOwnPropertySymbols(id).flatMap(key=>id[key]);return ids.map(id=>shipment(id));};
  expect((await f.call('get','/invoice-interior/:id/print')).status).toBe(200);
  expect((await f.call('post','/invoice-interior/:id/email',{email:'fixture@example.test'})).status).toBe(200);
});

test('full shipment with decimal unit prices receives the full project costs', async () => {
  const m=models(),p={...sale(),items:[{id:1,qty:1,harga_satuan:100.49,subtotal:100.49}],biaya_kirim:1000};
  m.SuratJalanInterior.findAll=async()=>[{id:1,penjualan_interior_id:1,items:[{qty_kirim:1,item:p.items[0]}]}];
  const inv={id:1,penjualan_interior_id:1,surat_jalan_ids:'[1]',penjualan:p};
  const value=await createInteriorFinance(m).invoiceInteriorAmount(inv);
  expect(value.costs.biaya_kirim).toBe(1000);
  expect(value.total).toBe(1100);
});

test('invoice counter reuses caller transaction instead of opening a nested connection', async () => {
  const file=path.join(root,'backend/src/utils/generateNomor.js'),native=createRequire(file),tx={LOCK:{UPDATE:'UPDATE'}},calls=[];
  const counter={last_number:0,save:async options=>calls.push(options)};const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,require:id=>id==='../models'?{DocumentCounter:{findOrCreate:async options=>{calls.push(options);return[counter];}}}:id==='../config/database'?{transaction:()=>{throw Error('Nested transaction');}}:native(id)});
  expect(await module.exports.generateNomorInvoice('FAKTUR','2026-11-01',false,tx)).toContain('00001/INV/');
  expect(calls.every(options=>options.transaction===tx)).toBe(true);
});
