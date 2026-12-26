// Generated product art for seed data: /img/<hue>-<codepoint>-<view>.svg
export function placeholderSvg(pathname) {
  const m = pathname.match(/^\/img\/(\d{1,3})-([0-9a-f]{2,6})-(\d)\.svg$/);
  const hue = m ? Number(m[1]) : 220;
  const icon = m ? String.fromCodePoint(Math.min(parseInt(m[2], 16), 0x10ffff)) : '🛍';
  const view = m ? Number(m[3]) : 0;
  const size = [190, 250, 140][view % 3];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
<rect width="400" height="400" fill="hsl(${hue},55%,${93 - view * 3}%)"/>
<circle cx="${200 + view * 40}" cy="${200 - view * 30}" r="140" fill="hsl(${hue},60%,85%)"/>
<text x="200" y="205" font-size="${size}" text-anchor="middle" dominant-baseline="central">${icon}</text></svg>`;
}
