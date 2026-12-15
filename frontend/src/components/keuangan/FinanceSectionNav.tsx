import Link from 'next/link';

export type FinanceSection = 'ringkasan' | 'penjualan' | 'piutang' | 'uangMuka' | 'kasBank' | 'marketplace' | 'jurnal' | 'laporan' | 'display' | 'offline' | 'lunarea' | 'interior' | 'online' | 'all';
const sections = [
  ['ringkasan', 'Ringkasan', '/dashboard/keuangan'],
  ['penjualan', 'Penjualan', '/dashboard/keuangan?view=penjualan'],
  ['piutang', 'Piutang Customer', '/dashboard/piutang-usaha?view=all'],
  ['uangMuka', 'Uang Muka', '/dashboard/keuangan?view=uangMuka'],
  ['kasBank', 'Kas & Bank', '/dashboard/keuangan?view=kasBank'],
  ['marketplace', 'Dana Marketplace', '/dashboard/keuangan?view=marketplace'],
  ['jurnal', 'Jurnal', '/dashboard/transaksi'],
  ['laporan', 'Laporan Akun', '/dashboard/keuangan?view=laporan'],
  ['display', 'Barang Display', '/dashboard/piutang-display'],
] as const;
export default function FinanceSectionNav({ active }: { active: FinanceSection }) {
  const selected = ['offline', 'lunarea', 'interior', 'online', 'all'].includes(active) ? 'piutang' : active;
  return <nav aria-label="Laporan keuangan" className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-3">
    {sections.map(([key, label, href]) => <Link key={key} href={href} aria-current={selected === key ? 'page' : undefined}
      className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 ${selected === key ? 'bg-red-50 text-red-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
      {label}
    </Link>)}
  </nav>;
}
