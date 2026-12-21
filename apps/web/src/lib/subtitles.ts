// Client-side .srt / .vtt subtitle loader (zero server uploads!).
export async function subtitleFileToVttUrl(file: File): Promise<{ label: string; url: string }> {
  const raw = await file.text();
  let vtt = raw.replace(/\r\n?/g, '\n').trim();
  if (!vtt.startsWith('WEBVTT')) {
    // Convert standard SubRip (.srt) timestamps 00:01:23,456 -> 00:01:23.456
    const converted = vtt
      .replace(/^\uFEFF/, '')
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    vtt = `WEBVTT\n\n${converted}\n`;
  }
  const blob = new Blob([vtt], { type: 'text/vtt;charset=utf-8' });
  const label = file.name.replace(/\.(srt|vtt)$/i, '').slice(0, 36) || 'Local captions';
  return { label, url: URL.createObjectURL(blob) };
}
