import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectIntro } from '../ui/ProjectIntro';
import { App } from './App';

describe('development screen', () => {
  it('renders the project name and approved development version', () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toMatch(/<h1\b[^>]*>WORLD : REWRITE<\/h1>/);
    expect(markup).toContain('>V0.1.0 DEV<');
  });

  it('renders the version supplied to the UI component', () => {
    const markup = renderToStaticMarkup(<ProjectIntro version="0.1.1" />);

    expect(markup).toContain('>V0.1.1 DEV<');
  });
});
