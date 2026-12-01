/** 快捷键守卫：组合键、按住不放、焦点在输入控件上时不处理（进度条例外，方便边拖边按） */
export function shouldHandleHotkey(e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; repeat: boolean; target: unknown }): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
  const t = e.target as { tagName?: string; type?: string } | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return t.tagName === 'INPUT' && t.type === 'range';
  return true;
}
