import { describe, expect, it } from 'vitest';
import { cleanEmailHtml as clean } from './email-html';

describe('cleanEmailHtml', () => {
  it('keeps the simple formatting the old emails use', () => {
    const html = '<p>Dear <strong>%customer_full_name%</strong>,<br><br>Booked <em>%service_name%</em>.</p><ul><li>One</li></ul><p style="text-align: center">x</p><a target="_blank" rel="noopener noreferrer nofollow" href="https://potterybytolu.com/refund_returns/">click here</a>';
    expect(clean(html)).toBe(html);
  });
  it('keeps placeholders used as links', () => {
    expect(clean('<a href="%booking_link%">View</a>')).toBe('<a href="%booking_link%">View</a>');
  });
  it('removes scripts, styles, frames and forms with what is inside them', () => {
    expect(clean('<p>a</p><script>alert(1)</script><style>p{}</style><iframe src="https://x"></iframe>b')).toBe('<p>a</p>b');
    expect(clean('<form action="https://evil"><input name="card"><button>Pay</button></form>')).toBe('Pay');
    expect(clean('<scr<script>ipt>alert(1)</script>')).not.toMatch(/<script/i);
    expect(clean('<p>x</p><script>never closed')).toBe('<p>x</p>');
    expect(clean('<SCRIPT SRC=//evil.js></SCRIPT>')).toBe('');
  });
  it('removes event handlers and dangerous links', () => {
    const out = clean('<p onclick="x()" onmouseover=y()>Hi</p><img src="https://a.test/x.png" onerror="alert(1)"><a href="javascript:alert(1)">a</a><a href="java&#115;cript:alert(1)">b</a><a href=" JaVaScRiPt:alert(1)">c</a><a href="data:text/html,x">d</a>');
    expect(out).not.toMatch(/onclick|onmouseover|onerror|javascript|data:/i);
    expect(out).toContain('<img src="https://a.test/x.png">');
    expect(out).toContain('<a>a</a>');
  });
  it('does not let a quoted value smuggle in an attribute', () => {
    expect(clean('<a title="x onclick=alert(1)" href="https://a.test">t</a>')).toBe('<a title="x onclick=alert(1)" href="https://a.test">t</a>');
    expect(clean('<a title=x onclick=alert(1)>t</a>')).toBe('<a title="x">t</a>');
    expect(clean('<a href="https://a.test" title="a&quot; onclick=&quot;x">t</a>')).not.toMatch(/" onclick/);
  });
  it('cleans inline styles', () => {
    expect(clean('<p style="color: red; background: url(https://evil/x); behavior: url(x)">x</p>')).toBe('<p style="color: red">x</p>');
    expect(clean('<p style="width: expression(alert(1))">x</p>')).toBe('<p>x</p>');
    expect(clean('<p style="position: fixed; top: 0">x</p>')).toBe('<p>x</p>');
  });
  it('turns unknown tags into their text and escapes stray brackets', () => {
    expect(clean('<marquee>hi</marquee> 3 < 4 > 2')).toBe('hi 3 &lt; 4 &gt; 2');
    expect(clean('<!-- note --><p>x</p>')).toBe('<p>x</p>');
    expect(clean('<svg><a href="https://x"><text>hi</text></a></svg>ok')).toBe('ok');
  });
  it('images only over https, and only with a source', () => {
    expect(clean('<img src="http://a.test/x.png">')).toBe('');
    expect(clean('<img alt="x">')).toBe('');
  });
  it('adds rel when a link opens a new tab', () => {
    expect(clean('<a href="https://a.test" target="_blank">x</a>')).toBe('<a href="https://a.test" target="_blank" rel="noopener noreferrer">x</a>');
  });
});
