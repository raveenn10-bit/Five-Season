import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export const BrandPreloader: React.FC = () => {
  const reduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined') return false;
    return !window.sessionStorage.getItem('fs_preloader_seen');
  });

  useEffect(() => {
    if (!visible) return;
    const timeout = window.setTimeout(() => {
      setVisible(false);
      window.sessionStorage.setItem('fs_preloader_seen', '1');
    }, reduceMotion ? 150 : 950);
    return () => window.clearTimeout(timeout);
  }, [visible, reduceMotion]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-obsidian text-ivory"
          aria-hidden="true"
        >
          <motion.img
            src="/images/brand/logo-five-season.webp"
            alt="Salon FiveSeason"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
            className="h-28 w-28 object-contain"
          />
          <p className="mt-4 font-editorial text-sm tracking-[0.35em] text-champagne uppercase">
            The Fifth Element
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
