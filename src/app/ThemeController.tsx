import { useEffect } from 'react';
import { useSettings } from '@/hooks/useStores';
import { useMediaQuery } from '@/hooks/useMisc';

const FONT_SIZES = { sm: '15px', md: '16.5px', lg: '18px', xl: '19.5px' } as const;
const WIDTHS = { narrow: '62ch', comfortable: '72ch', wide: '92ch' } as const;

/** The reading theme actually in effect ("system" resolved against the OS preference). */
export function useResolvedTheme(): 'light' | 'dark' {
  const settings = useSettings();
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
  return settings.theme === 'system' ? (prefersDark ? 'dark' : 'light') : settings.theme;
}

/** Applies reading preferences as attributes / CSS variables on <html>. Renders nothing. */
export function ThemeController() {
  const settings = useSettings();
  const theme = useResolvedTheme();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.codeTheme = settings.codeTheme;
    root.style.setProperty('--reading-size', FONT_SIZES[settings.fontSize]);
    root.style.setProperty('--reading-width', WIDTHS[settings.readingWidth]);
    root.style.colorScheme = theme;
  }, [theme, settings.codeTheme, settings.fontSize, settings.readingWidth]);

  return null;
}
