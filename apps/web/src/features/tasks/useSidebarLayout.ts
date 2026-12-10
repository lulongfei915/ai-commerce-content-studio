import { useEffect, useState } from 'react';

const mobileQuery = '(max-width: 700px)';

export function useSidebarLayout() {
  const [mobile, setMobile] = useState(() => window.matchMedia?.(mobileQuery).matches ?? false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(true);

  useEffect(() => {
    const query = window.matchMedia?.(mobileQuery);
    const update = (event: MediaQueryListEvent) => setMobile(event.matches);
    query?.addEventListener('change', update);
    return () => query?.removeEventListener('change', update);
  }, []);

  function toggle() {
    setDesktopCollapsed((collapsed) => !collapsed);
  }
  return { collapsed: !mobile && desktopCollapsed, mobile, toggle };
}
