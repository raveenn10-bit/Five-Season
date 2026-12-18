import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { erpApi } from '@/lib/api/client';
import { BeforeAfterSlider } from '@/components/ui/BeforeAfterSlider';

export const GalleryPage: React.FC = () => {
  const [filter, setFilter] = useState<string>('all');
  const { data: content } = useQuery({ queryKey: ['content'], queryFn: erpApi.getPublicContent });
  const items = content?.gallery ?? [];
  const filtered = filter === 'all' ? items : items.filter((i) => i.category === filter);

  return (
    <div className="mx-auto max-w-7xl px-6 pt-32 pb-28 lg:px-10 space-y-12">
      <div className="max-w-3xl space-y-4 border-b border-champagne/20 pb-8">
        <p className="editorial-kicker">Editorial Lookbook</p>
        <h1 className="font-editorial text-5xl sm:text-6xl text-ivory">Gallery</h1>
        <p className="text-sm text-ivory/75">
          All imagery below is clearly marked as conceptual commercial editorial photography until genuine studio photography is uploaded via the FIVE SEASONS ERP &amp; Cloudflare R2 media library.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {['all', 'haircut', 'styling', 'coloring', 'skincare', 'nails', 'interior', 'campaign'].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilter(cat)}
            className={`border px-4 py-2 text-xs tracking-widest uppercase ${
              filter === cat ? 'border-champagne bg-champagne text-obsidian font-semibold' : 'border-champagne/25 text-ivory/80'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((item) => (
          <figure key={item.id} className="border border-champagne/15 bg-obsidian-soft">
            <div className="relative aspect-[4/5] overflow-hidden">
              <img src={item.imageUrl} alt={item.title} loading="lazy" className="h-full w-full object-cover" />
              {item.isConceptual && (
                <span className="absolute top-3 left-3 bg-obsidian/80 px-2.5 py-1 text-[10px] tracking-widest uppercase text-champagne">
                  Conceptual
                </span>
              )}
            </div>
            <figcaption className="p-4">
              <p className="font-editorial text-2xl text-ivory">{item.title}</p>
              <p className="mt-1 text-xs text-taupe">{item.caption}</p>
            </figcaption>
          </figure>
        ))}
      </div>

      <div className="border-t border-champagne/20 pt-14 max-w-4xl">
        <p className="editorial-kicker mb-2">Transformation Showcase</p>
        <h2 className="font-editorial text-4xl text-ivory mb-6">Before &amp; After Comparison</h2>
        <BeforeAfterSlider
          beforeImage="/images/services/haircut/textured-low-fade-craft.webp"
          afterImage="/images/portraits/editorial-grooming-portrait.webp"
          caption="Conceptual preview — replace with authorized client transformations via ERP."
        />
      </div>
    </div>
  );
};
