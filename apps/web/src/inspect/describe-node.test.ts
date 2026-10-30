import { describe, expect, it } from 'vitest';
import type { NodeInfo } from '@studio/contract/runtime-messages';
import { describeNode } from './describe-node.js';

const info = (values: Record<string, string>, tokens: Record<string, string> = {}, text = 'Chữ'): NodeInfo => ({
  node: 'S07.next',
  rect: { x: 24.4, y: 412, width: 364, height: 55.6 },
  tag: 'button',
  text,
  role: 'Button/Primary',
  nav: 'S08',
  style: {
    values: {
      display: 'flex', 'flex-direction': 'row', 'justify-content': 'center', 'align-items': 'center', gap: '12px',
      'padding-top': '0px', 'padding-right': '16px', 'padding-bottom': '0px', 'padding-left': '16px',
      'background-color': '#E4642B', 'border-top-color': '#E4642B', 'border-top-width': '0px', 'border-top-style': 'none',
      'border-radius': '16px', 'box-shadow': 'none',
      color: '#FFFFFF', 'font-family': '"Inter", system-ui', 'font-size': '18px', 'font-weight': '600', 'line-height': '24px', 'letter-spacing': 'normal',
      ...values,
    },
    tokens,
  },
});

describe('describeNode', () => {
  it('bố cục: kích thước làm tròn, padding bốn cạnh, gap, hướng và căn flex', () => {
    const { layout } = describeNode(info({}));
    expect(layout).toMatchObject({ width: '364', height: '56', x: '24', y: '412', gap: '12' });
    expect(layout.padding).toEqual({ top: '0', right: '16', bottom: '0', left: '16' });
    expect(layout.flex).toEqual({ direction: 'Ngang', align: 'giữa, giữa' });
  });

  it('không phải flex thì không có hướng và căn', () => {
    expect(describeNode(info({ display: 'block', gap: 'normal' })).layout).toMatchObject({ flex: undefined, gap: undefined });
  });

  it('fill có token thì mang tên token, màu viết cứng thì không có token', () => {
    expect(describeNode(info({}, { 'background-color': '--color-accent-default' })).style.fill).toEqual({ hex: '#E4642B', token: '--color-accent-default' });
    expect(describeNode(info({ 'background-color': '#FFE3CC' })).style.fill).toEqual({ hex: '#FFE3CC', token: undefined });
  });

  it('nền trong suốt, viền none, bóng none: không có giá trị', () => {
    const { style } = describeNode(info({ 'background-color': '#00000000' }));
    expect(style).toEqual({ fill: undefined, border: undefined, radius: '16', shadow: undefined });
  });

  it('viền có độ dày và kiểu thì hiện màu và độ dày', () => {
    const { style } = describeNode(info({ 'border-top-width': '2px', 'border-top-style': 'solid', 'border-top-color': '#1F7A45' }));
    expect(style.border).toEqual({ color: { hex: '#1F7A45', token: undefined }, width: '2 px' });
  });

  it('chữ: font đầu tiên bỏ ngoặc kép, giãn chữ normal là 0, chữ lớn theo cỡ và độ đậm', () => {
    const text = describeNode(info({})).text;
    expect(text).toMatchObject({ font: 'Inter', size: '18', weight: '600', lineHeight: '24', letterSpacing: '0', large: false });
    expect(describeNode(info({ 'font-size': '24px', 'font-weight': '400' })).text?.large).toBe(true);
    expect(describeNode(info({ 'font-size': '19px', 'font-weight': '700' })).text?.large).toBe(true);
  });

  it('phần tử không có chữ thì không có nhóm chữ', () => {
    expect(describeNode(info({}, {}, '')).text).toBeUndefined();
  });

  it('hợp đồng: data-node, data-role, data-nav', () => {
    expect(describeNode(info({}))).toMatchObject({ node: 'S07.next', role: 'Button/Primary', nav: 'S08' });
  });
});
