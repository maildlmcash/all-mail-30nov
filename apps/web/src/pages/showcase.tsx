// A real website generated on the spot by the same engine customers use (no screenshots).
import { useMemo } from 'react';
import { renderPage } from '@aiw/renderer';
import { instantSite } from '@aiw/templates';
import { withoutScripts } from '../lib/preview';

const SAMPLES: [string, string, string][] = [
  ['Sharma Sweets', 'bakery', 'Indore'],
  ['Glow Studio', 'salon', 'Pune'],
  ['Iyer & Co. Chartered Accountants', 'ca', 'Chennai'],
  ['Om Fitness', 'gym', 'Lucknow'],
  ['Saffron Kitchen', 'restaurant', 'Jaipur'],
  ['Bright Minds Coaching', 'coaching', 'Patna'],
  ['Dr. Mehta Dental Care', 'dentist', 'Ahmedabad'],
  ['Kumar Interiors', 'interior', 'Bengaluru'],
  ['Nilgiri Homestay', 'hotel', 'Ooty'],
  ['Pixel Pulse Agency', 'agency', 'Noida'],
];

export default function Showcase() {
  const { html, name } = useMemo(() => {
    const [name, industry, city] = SAMPLES[Math.floor(Math.random() * SAMPLES.length)];
    const { site } = instantSite({ name, industry, city, phone: '+91 98765 43210' });
    const page = site.pages[0];
    return { name, html: withoutScripts(renderPage(site, page, { mode: 'publish', baseUrl: 'https://example.com', allowCustomCode: false, badge: null, stillEmbeds: true })) };
  }, []);
  return (
    <div className="auth-preview" aria-label={`Example website for ${name}, generated just now`}>
      <div className="bar" aria-hidden>
        <i />
        <i />
        <i />
        <span>{name}</span>
      </div>
      <div className="frame">
        <iframe title={`Example website: ${name}`} sandbox="" srcDoc={html} tabIndex={-1} loading="lazy" />
      </div>
    </div>
  );
}
