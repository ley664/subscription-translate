export function notify(message: string, duration = 4500) {
  const notice = new Zotero.ProgressWindow({ window: Zotero.getMainWindow() });
  notice.show();
  notice.changeHeadline("订阅翻译");
  notice.addDescription(message);
  notice.startCloseTimer(duration);
}
