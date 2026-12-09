// FeedRank popup: kendi uyarı/soru penceresi (tarayıcının düz alert/confirm kutuları KULLANILMAZ).
// FRModal.ask({ tone, icon, title, text, account, confirm, confirmIcon, cancel }) -> 'yes' | 'no'
// Her şey DOM düğümüyle kurulur (innerHTML yok).
(function () {
  'use strict';

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function button(className, text, icon) {
    var element = node('button', className);
    element.type = 'button';
    if (icon) element.appendChild(FRIcons.svg(icon));
    element.appendChild(node('span', '', text));
    return element;
  }

  function ask(options) {
    return new Promise(function (resolve) {
      var dialog = node('dialog', 'swal tone-' + (options.tone || 'question'));
      dialog.id = 'ask';
      dialog.setAttribute('aria-labelledby', 'askTitle');
      var badge = FRIcons.mark(node('div'), options.icon || 'alert');
      var title = node('h2', '', options.title);
      title.id = 'askTitle';
      dialog.append(badge, title);
      if (options.text) dialog.appendChild(node('p', 'say', options.text));
      if (options.account) dialog.appendChild(node('p', 'account', options.account));

      var row = node('div', 'row');
      var no = null;
      if (options.cancel) {
        no = button('btn', options.cancel);
        no.id = 'askNo';
        row.appendChild(no);
      }
      var yes = button('btn ' + (options.tone === 'danger' ? 'danger' : 'primary'), options.confirm, options.confirmIcon);
      yes.id = 'askYes';
      row.appendChild(yes);
      dialog.appendChild(row);

      var answer = 'no';
      function close() {
        if (dialog.classList.contains('bye')) return;
        dialog.classList.add('bye');
        setTimeout(function () { dialog.close(); }, 160);
      }
      if (no) no.addEventListener('click', close);
      yes.addEventListener('click', function () { answer = 'yes'; close(); });
      dialog.addEventListener('cancel', function (event) { event.preventDefault(); close(); });
      dialog.addEventListener('close', function () { dialog.remove(); resolve(answer); });
      document.body.appendChild(dialog);
      dialog.showModal();
      yes.focus();
    });
  }

  globalThis.FRModal = { ask: ask };
})();
