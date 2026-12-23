// What the tester must never do on its own: log out, buy, send or delete.
const ENGLISH = 'delete|remove|erase|pay|buy|purchase|order|checkout|donate|log ?out|sign ?out|log ?off|unsubscribe|cancel|deactivate|send|publish|submit|confirm|transfer|withdraw|book now';
// The same in other languages. These are beginnings of words, because the endings change. "_" is the end of a word.
const LATIN = `lösch entfern kauf bezahl bestell abmeld auslogg senden überweis kündig spenden  elimin borrar compra pagar pedir_ cerrar.ses enviar donar_
  supprim effacer achet achèt payer commander déconn envoyer  rimuov cancella acquist paga_ ordina_ esci_ invia_ disconnett  exclui apagar sair_ terminar.sess
  verwijder kopen_ betal bestel uitlog afmeld verzend verstuur  usuń kup_ zapłać zamów wyloguj wyślij  sil_ satın.al öde_ sipariş çıkış gönder  hapus beli_ bayar keluar kirim`;
const OTHER = 'удал купить оплат заказ выйти отправ  حذف إزالة شراء دفع خروج إرسال  हटा मिटा डिलीट खरीद ख़रीद भुगतान लॉग.?आउट साइन.?आउट भेज  删除 刪除 移除 购买 購買 支付 付款 下单 下單 结账 結帳 退出 登出 注销 发送 發送 提交  削除 購入 支払 注文 ログアウト サインアウト 送信 退会  삭제 구매 결제 주문 로그아웃 보내기 전송 탈퇴';
const RISKY_LABEL = new RegExp(`\\b(?:${ENGLISH})\\b|(?<!\\p{L})(?:${LATIN.trim().split(/\s+/).join('|').replaceAll('_', '(?!\\p{L})')})|${OTHER.split(/\s+/).join('|')}`, 'iu');
const RISKY_ADDRESS = new RegExp([
  '/(log[-_]?(out|off)|sign[-_]?(out|off)|unsubscribe|deactivate)(?=[/?.#]|$)',
  '/(delete|remove|destroy|cancel)(?=[/?#]|$|[-_](account|user|item|profile|order))',
  '[?&][\\w-]*(action|act|do|op|cmd|task)=(log-?out|delete|del|remove|destroy|cancel|add|buy|clear|unsubscribe)\\b',
  '[?&](logout|delete|remove|del)(=|&|$)',
].join('|'), 'i');

const isRiskyAddress = (url) => { try { const u = new URL(url); return RISKY_ADDRESS.test(u.pathname + u.search + u.hash.replace(/^#!?/, '')); } catch { return false; } };

/** GraphQL sends its reading requests with POST as well, so those are recognised by their content. */
function onlyReads(request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return true;
  if (request.method() !== 'POST') return false;
  try {
    const body = JSON.parse(request.postData()), calls = Array.isArray(body) ? body : [body];
    return calls.length > 0 && calls.every((c) => typeof c.query === 'string' && /^\s*(#.*\n\s*)*(query\b|\{|fragment\b)/.test(c.query) && !/\bmutation\b/.test(c.query));
  } catch { return false; }
}

module.exports = { RISKY_LABEL, isRiskyAddress, onlyReads };
