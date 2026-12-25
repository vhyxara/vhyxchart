import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { VhyxChartStatic } from '../src/static.js';
import { neon, registerLook } from '../src/neon.js';

const NEON = '---\nlook: neon\n---\nflowchart LR\n  a --> b\n';
const draw = (): string => renderToStaticMarkup(<VhyxChartStatic animated={false}>{NEON}</VhyxChartStatic>);

describe('neon in React', () => {
  it('is plain until registered through @vhyxchart/react/neon', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(draw()).toContain('class="vc vc-flow vc-ambient"');
    expect(warn).toHaveBeenCalledTimes(1);
    registerLook(neon);
    expect(draw()).toContain('class="vc vc-flow vc-neon"');
    warn.mockRestore();
  });
});
