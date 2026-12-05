import { Suspense } from 'react';
import FinanceWorkspace from '@/components/keuangan/FinanceWorkspace';

export default function KeuanganPage() {
  return <Suspense fallback={<p role="status">Memuat keuangan…</p>}><FinanceWorkspace /></Suspense>;
}
