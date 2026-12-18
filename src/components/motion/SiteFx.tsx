import React, { useEffect } from 'react';
import { motion, useMotionValue, useScroll, useSpring } from 'framer-motion';

/** Top scroll progress bar + soft cursor glow (desktop, respects reduced motion). */
export const SiteFx: React.FC = () => {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 120, damping: 24 });
  const x = useMotionValue(-400);
  const y = useMotionValue(-400);
  const sx = useSpring(x, { stiffness: 140, damping: 22 });
  const sy = useSpring(y, { stiffness: 140, damping: 22 });
  useEffect(() => {
    if (window.matchMedia('(pointer: coarse), (prefers-reduced-motion: reduce)').matches) return;
    const move = (e: PointerEvent) => {
      x.set(e.clientX - 200);
      y.set(e.clientY - 200);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, [x, y]);
  return (
    <>
      <motion.div aria-hidden="true" className="fs-scroll-progress fixed left-0 right-0 top-0 z-[60] h-[3px] origin-left" style={{ scaleX }} />
      <motion.div aria-hidden="true" className="fs-cursor-glow pointer-events-none fixed left-0 top-0 z-[5] hidden h-[400px] w-[400px] rounded-full md:block" style={{ x: sx, y: sy }} />
    </>
  );
};
