// imaging/framecheck.ts — 成片帧白页占比采样（imaging 底座唯一实现）。
//
// 原先在 packages/karaoke/src/scan_blank.ts、packages/karaoke/src/build_video.ts、
// packages/storyteller/src/render_act_frames.ts 各抄了一份，统一收口到此处。
import sharp from 'sharp'

/** 近纯白像素占比（默认 resize 160×90，min(R,G,B) >= 250）。 */
export async function whiteRatio(png: string, w = 160, h = 90): Promise<number> {
  const { data } = await sharp(png).removeAlpha().resize(w, h).raw()
    .toBuffer({ resolveWithObject: true })
  let white = 0
  for (let i = 0; i < data.length; i += 3) {
    if (data[i]! >= 250 && data[i + 1]! >= 250 && data[i + 2]! >= 250) white++
  }
  return white / (w * h)
}
