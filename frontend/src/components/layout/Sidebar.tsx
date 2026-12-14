'use client';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import useAuthStore from '@/store/authStore';
import GlobalSearch from '@/components/GlobalSearch';
import { useDashboardBadges } from '@/hooks/useDashboardBadges';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  ClipboardList,
  ChevronDown,
  LogOut,
  Users,
  Folder,
  Settings,
  Wallet,
} from 'lucide-react';

interface NavItem {
  label: string;
  href?: string;
  icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  children?: { label: string; href: string }[];
  devOnly?: boolean;
  devOrSuperAdminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  {
    label: 'Penjualan',
    icon: ShoppingCart,
    children: [
      { label: 'Semua Penjualan', href: '/dashboard/penjualan' },
      { label: 'Penjualan Offline', href: '/dashboard/penjualan/offline' },
      { label: 'Penjualan Lunarea', href: '/dashboard/penjualan/lunarea' },
      { label: 'Penjualan Online', href: '/dashboard/penjualan/online' },
      { label: 'Display', href: '/dashboard/display' },
      { label: 'Penjualan Interior', href: '/dashboard/penjualan/interior' },
    ],
  },
  { label: 'Master Barang', href: '/dashboard/master/barang', icon: Package },
  { label: 'Master Online', href: '/dashboard/master/online', icon: Settings, devOrSuperAdminOnly: true },
  { label: 'Semua Surat', href: '/dashboard/surat', icon: Folder },
  {
    label: 'Keuangan',
    icon: Wallet,
    children: [
      { label: 'Ringkasan Keuangan', href: '/dashboard/keuangan' },
      { label: 'Penjualan', href: '/dashboard/keuangan?view=penjualan' },
      { label: 'Piutang Customer', href: '/dashboard/piutang-usaha?view=all' },
      { label: 'Uang Muka Customer', href: '/dashboard/keuangan?view=uangMuka' },
      { label: 'Kas & Bank', href: '/dashboard/keuangan?view=kasBank' },
      { label: 'Dana Marketplace', href: '/dashboard/keuangan?view=marketplace' },
      { label: 'Jurnal', href: '/dashboard/transaksi' },
      { label: 'Laporan Akun', href: '/dashboard/keuangan?view=laporan' },
      { label: 'Barang Display', href: '/dashboard/piutang-display' },
    ],
  },
  { label: 'Pengguna', href: '/dashboard/pengguna', icon: Users, devOrSuperAdminOnly: true },
  { label: 'Log Aktivitas', href: '/dashboard/log-activity', icon: ClipboardList, devOnly: true },
  { label: 'Pengaturan', href: '/dashboard/pengaturan', icon: Settings, devOnly: true },
];

export default function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const financeRoute = pathname.startsWith('/dashboard/keuangan') || pathname.startsWith('/dashboard/piutang-usaha') || pathname.startsWith('/dashboard/piutang-display');
  const [openMenus, setOpenMenus] = useState<string[]>(['Penjualan', ...(financeRoute ? ['Keuangan'] : [])]);
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const { badges } = useDashboardBadges();

  const handleLogout = () => {
    logout();
    router.replace('/login');
  };

  const toggleMenu = (label: string) => {
    setOpenMenus((prev) =>
      prev.includes(label) ? prev.filter((m) => m !== label) : [...prev, label]
    );
  };

  const currentView = searchParams.get('view') || '';

  const hrefPath = (href: string) => href.split('?')[0];
  const hrefView = (href: string) => new URLSearchParams(href.split('?')[1] || '').get('view') || '';

  const isMenuActive = (item: NavItem) => {
    if (item.href) {
      const base = hrefPath(item.href);
      return base === '/dashboard' ? pathname === base : pathname.startsWith(base);
    }
    return item.children?.some((c) => pathname.startsWith(hrefPath(c.href))) ?? false;
  };

  const isChildActive = (href: string) => {
    const base = hrefPath(href);
    const view = hrefView(href);
    if (base !== pathname) return false;
    if (base === '/dashboard/piutang-usaha') return currentView ? (view === 'all' ? ['all', 'offline', 'interior', 'online'].includes(currentView) : currentView === view) : view === 'all';
    if (base === '/dashboard/keuangan') return view ? currentView === view : !currentView || currentView === 'ringkasan';
    return true;
  };

  const badgeText = (value: number) => (value > 99 ? '99+' : String(value));

  const childBadgeCount = (href: string) => {
    if (href === '/dashboard/penjualan/offline') return badges.offlineActive;
    if (href === '/dashboard/penjualan/interior') return badges.interiorActive;
    if (href === '/dashboard/penjualan/online') return badges.onlineWaitingPayment || badges.onlineWebsiteTodo;
    return 0;
  };

  const childBadgeTone = (href: string) => (
    href === '/dashboard/penjualan/online' && badges.onlineWaitingPayment > 0 ? 'warning' : 'danger'
  );

  const badgeStyle = (tone: 'danger' | 'warning' = 'danger') => ({
    minWidth: 20,
    height: 20,
    padding: '0 6px',
    borderRadius: 999,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: tone === 'warning' ? '#f59e0b' : '#ef4444',
    color: '#fff',
    fontSize: 10,
    fontWeight: 800,
    lineHeight: 1,
    boxShadow: tone === 'warning' ? '0 8px 18px rgba(245,158,11,.25)' : '0 8px 18px rgba(239,68,68,.28)',
  });

  return (
    <>
      <div style={{
        width: 260,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#0f172a',
        color: 'rgba(255,255,255,0.7)',
        borderRight: '1px solid rgba(255,255,255,0.06)',
        flexShrink: 0,
      }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/img/logoilena.svg" alt="ILENA" style={{ height: 24, width: 'auto' }} />
          </div>
        </div>
        <div style={{ padding: '10px 12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <GlobalSearch dark />
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 10px' }}>
          <div style={{
            fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
            letterSpacing: '0.12em', color: 'rgba(255,255,255,0.2)',
            padding: '0 8px', marginBottom: 10,
          }}>
            Navigasi Utama
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {NAV_ITEMS.map((item) => {
              if (item.devOnly && user?.role !== 'DEV') return null;
              if (item.devOrSuperAdminOnly && user?.role !== 'DEV' && user?.role !== 'SUPER_ADMIN') return null;

              const active = isMenuActive(item);
              const hasChildren = !!item.children;
              const isOpen = openMenus.includes(item.label);

              return (
                <div key={item.label}>
                  {hasChildren ? (
                    <button
                      onClick={() => toggleMenu(item.label)}
                      style={{
                        width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                        padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                        backgroundColor: active ? 'rgba(250,47,47,0.12)' : 'transparent',
                        color: active ? '#fca5a5' : 'rgba(255,255,255,0.7)',
                        textAlign: 'left',
                      }}
                    >
                      <item.icon size={17} color={active ? '#fca5a5' : 'rgba(255,255,255,0.35)'} strokeWidth={1.75} />
                      <span style={{ flex: 1, fontSize: 13, fontWeight: active ? 600 : 500 }}>{item.label}</span>
                      {item.label === 'Penjualan' && badges.penjualanTotal > 0 && (
                        <span
                          title={`${badges.penjualanTotal} penjualan perlu follow up`}
                          style={badgeStyle(badges.onlineWaitingPayment > 0 ? 'warning' : 'danger')}
                        >
                          {badgeText(badges.penjualanTotal)}
                        </span>
                      )}
                      <ChevronDown
                        size={13}
                        color="rgba(255,255,255,0.25)"
                        strokeWidth={2}
                        style={{
                          transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                          transition: 'transform 0.2s ease',
                        }}
                      />
                    </button>
                  ) : (
                    <Link
                      href={item.href!}
                      onClick={onNavigate}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10,
                        padding: '8px 10px', borderRadius: 8, textDecoration: 'none',
                        backgroundColor: active ? 'rgba(250,47,47,0.12)' : 'transparent',
                        color: active ? '#fca5a5' : 'rgba(255,255,255,0.7)',
                      }}
                    >
                      <item.icon size={17} color={active ? '#fca5a5' : 'rgba(255,255,255,0.35)'} strokeWidth={1.75} />
                      <span style={{ fontSize: 13, fontWeight: active ? 600 : 500 }}>{item.label}</span>
                    </Link>
                  )}

                  {hasChildren && isOpen && (
                    <div style={{ marginLeft: 26, marginTop: 2, paddingLeft: 14, borderLeft: '1px solid rgba(255,255,255,0.07)', display: 'flex', flexDirection: 'column', gap: 1 }}>
                      {item.children?.map((child) => {
                        const childActive = isChildActive(child.href);
                        const count = childBadgeCount(child.href);
                        const tone = childBadgeTone(child.href);
                        return (
                          <Link
                            key={child.href}
                            href={child.href}
                            onClick={onNavigate}
                            style={{
                              display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 6,
                              textDecoration: 'none', fontSize: 12.5,
                              fontWeight: childActive ? 600 : 400,
                              color: childActive ? '#fca5a5' : 'rgba(255,255,255,0.45)',
                            }}
                          >
                            <span style={{ flex: 1 }}>{child.label}</span>
                            {count > 0 && (
                              <span
                                title={child.href === '/dashboard/penjualan/online' && badges.onlineWaitingPayment > 0
                                  ? `${badges.onlineWaitingPayment} order online menunggu pembayaran`
                                  : `${count} data perlu follow up`}
                                style={badgeStyle(tone)}
                              >
                                {badgeText(count)}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div style={{ padding: '12px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <Link
            href="/dashboard/profil"
            onClick={onNavigate}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 10px', marginBottom: 4, borderRadius: 8,
              textDecoration: 'none',
              backgroundColor: pathname === '/dashboard/profil' ? 'rgba(250,47,47,0.12)' : 'transparent',
            }}
            onMouseEnter={(e) => {
              if (pathname !== '/dashboard/profil')
                (e.currentTarget as HTMLAnchorElement).style.backgroundColor = 'rgba(255,255,255,0.04)';
            }}
            onMouseLeave={(e) => {
              if (pathname !== '/dashboard/profil')
                (e.currentTarget as HTMLAnchorElement).style.backgroundColor = 'transparent';
            }}
          >
            <div style={{
              width: 28, height: 28, borderRadius: 6, flexShrink: 0,
              background: 'linear-gradient(135deg, #d41a1a, #b91414)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11, fontWeight: 700, color: '#fff',
            }}>
              {user?.username?.[0]?.toUpperCase() || 'U'}
            </div>
            <div style={{ overflow: 'hidden', flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 12.5, color: 'rgba(255,255,255,0.85)', lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.username}
              </div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginTop: 2 }}>
                {user?.role} · Edit Profil
              </div>
            </div>
          </Link>
          <button
            onClick={() => setLogoutConfirm(true)}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
              backgroundColor: 'transparent', color: 'rgba(255,255,255,0.4)',
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.backgroundColor = 'rgba(239,68,68,0.08)';
              (e.currentTarget as HTMLButtonElement).style.color = '#fca5a5';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.backgroundColor = 'transparent';
              (e.currentTarget as HTMLButtonElement).style.color = 'rgba(255,255,255,0.4)';
            }}
          >
            <LogOut size={15} strokeWidth={1.75} />
            <span style={{ fontSize: 13, fontWeight: 600 }}>Keluar Sistem</span>
          </button>
        </div>
      </div>


      {logoutConfirm && createPortal(
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(4px)',
        }}>
          <div style={{
            width: 320, background: '#fff', borderRadius: 16, padding: 24,
            boxShadow: '0 20px 60px rgba(15,23,42,0.25)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: '#fef2f2', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <LogOut size={18} color="#ef4444" />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a' }}>Keluar Sistem</div>
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>Sesi Anda akan diakhiri</div>
              </div>
            </div>
            <p style={{ fontSize: 13, color: '#475569', margin: '0 0 20px' }}>
              Yakin ingin keluar? Anda perlu login kembali untuk mengakses sistem.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setLogoutConfirm(false)}
                style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
              >
                Batal
              </button>
              <button
                onClick={handleLogout}
                style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: '#ef4444', color: '#fff', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
              >
                Ya, Keluar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
