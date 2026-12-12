import { t } from './i18n';
import type { HudModel } from '@arena/render';

const $ = <T extends HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;

export class HudDom {
  private readonly sides: HTMLElement[];
  constructor(private readonly root: HTMLElement, private readonly banner: HTMLElement) {
    this.sides = [$(root, '.p1'), $(root, '.p2')];
  }

  update(m: HudModel, labels?: [string, string]): void {
    this.sides.forEach((s, i) => {
      $(s, '.name').textContent = m.names[i]!;
      $(s, '.label').textContent = labels?.[i] ?? '';
      $(s, '.hp i').style.width = `${m.hp[i]! * 100}%`;
      $(s, '.meter i').style.width = `${m.meter[i]! * 100}%`;
      $(s, '.wins').textContent = '●'.repeat(m.wins[i]!);
      $(s, '.combo').textContent = m.combo[i]! >= 2 ? t("{0} 连击", m.combo[i]) : '';
    });
    $(this.root, '.timer').textContent = String(m.timer);
    $(this.root, '.round').textContent = t("第 {0} 局", m.round);
    this.banner.classList.toggle('result', !!m.resultVisible);
    this.banner.textContent = m.banner ?? '';
  }
}
