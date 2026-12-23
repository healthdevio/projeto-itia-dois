import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';

// Optional Playwright installation, resolved from the test environment.
const { chromium } = createRequire(import.meta.url)('playwright');
const dist = join(import.meta.dirname, '../../../../chat-omnia/dist');

export async function exerciseBrowser(app, issue, nextJob, directUser) {
  await app.listen(0, '127.0.0.1');
  const core = await app.getUrl();
  const browser = await chromium.launch({
    channel: process.env.PANEL_BROWSER_CHANNEL || 'chrome',
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('response', (r) => {
      if (r.status() >= 400)
        errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    page.on('dialog', (dialog) => dialog.accept());
    let signedIn = true;
    let embedTheme = 'light';
    await page.route('https://host.test/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<style>body{margin:0}iframe{width:100%;height:100%;border:none}</style>
    <iframe src="${core}/admin?embed=1&theme=${embedTheme}&system=portal&parentOrigin=https%3A%2F%2Fhost.test"></iframe>
    <script>const panel=document.querySelector('iframe');
    window.onmessage=async e=>{
      if(e.origin!=='${core}'||e.source!==panel.contentWindow)return;
      if(e.data.type==='omnia:logout-request')await fetch('/logout',{method:'POST'});
      if(e.data.type!=='omnia:request')return;
      const token=await (await fetch('/credential')).text();
      e.source.postMessage({type:'omnia:credential',id:e.data.id,token},e.origin);
    }</script>`,
      }),
    );
    await page.route('https://host.test/logout', (route) => {
      signedIn = false;
      return route.fulfill({ status: 204 });
    });
    await page.route('https://host.test/credential', (route) =>
      route.fulfill({ body: signedIn ? issue() : '' }),
    );
    await page.route(core + '/admin?*', (route) =>
      route.fulfill({ path: join(dist, 'index.html') }),
    );
    await page.route(core + '/favicon.svg', (route) =>
      route.fulfill({ path: join(dist, 'favicon.svg') }),
    );
    await page.route(core + '/assets/*', (route) =>
      route.fulfill({
        path: join(dist, 'assets', basename(route.request().url())),
      }),
    );
    await page.goto('https://host.test/');
    const frame = page.frameLocator('iframe');
    const button = (name) => frame.getByRole('button', { name, exact: true });
    const text = (name) => frame.getByText(name, { exact: true });
    await button('Sistemas').click();
    await frame
      .locator('article')
      .filter({ hasText: 'Vinculado ao Registry' })
      .getByRole('button')
      .click();
    await button('Documentos').click();
    await text('Documentos da base').waitFor();
    await button('Sistemas').click();
    await frame.getByLabel('Nome do sistema').fill('Sistema Browser');
    await button('Cadastrar').click();
    await frame
      .locator('article')
      .filter({ hasText: 'Sistema Browser' })
      .getByRole('button')
      .click();
    await frame.getByLabel('Nome do agente').fill('Assistente Browser');
    await button('Cadastrar').click();
    await button('Gerenciar documentos').click();
    await frame.getByLabel('Arquivo', { exact: true }).setInputFiles({
      name: 'manual-alpha.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('ALPHA-7291 atendimento 08h17 Protocolo Aurora'),
    });
    await button('Enviar arquivo').click();
    await frame.getByText(/Arquivo recebido/).waitFor();
    assert.ok(await nextJob());
    await button('Publicações').click();
    await button('Validar versão').click();
    await button('Publicar').click();
    await text('Versão publicada.').waitFor();
    await frame
      .getByText(/manual-alpha.txt.*Publicado/)
      .first()
      .waitFor();
    for (const theme of ['light', 'dark']) {
      embedTheme = theme;
      await page.reload();
      await button('Sistemas').click();
      await frame
        .locator('article')
        .filter({ hasText: 'Sistema Browser' })
        .getByRole('button')
        .click();
      await frame.locator('article').getByText('Assistente Browser').waitFor();
      await button('Gerenciar documentos').click();
      await frame
        .getByText(/manual-alpha.txt.*Publicado/)
        .first()
        .waitFor();
      for (const width of [320, 375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 850 });
        const size = await frame
          .locator('html')
          .evaluate((el) => [el.clientWidth, el.scrollWidth, el.dataset.theme]);
        assert.deepEqual(size, [width, width, theme]);
      }
    }
    await frame.getByLabel('Arquivo', { exact: true }).setInputFiles({
      name: 'vazio.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('   '),
    });
    await button('Enviar arquivo').click();
    await frame.getByText(/Arquivo recebido/).waitFor();
    assert.ok(await nextJob());
    await frame.getByRole('alert').waitFor();
    assert.ok(await button('Validar versão').isDisabled());
    const logout = page.waitForResponse('https://host.test/logout');
    await button('Sair do painel').click();
    await logout;
    await frame.getByText(/Painel fechado/).waitFor();
    await page.reload();
    await frame.getByText(/Sessão indisponível/).waitFor();
    assert.equal(signedIn, false);
    signedIn = true;
    await page.reload();
    await button('Sistemas').click();
    await frame.locator('article').getByText('Sistema Browser').waitFor();
    process.env.ADMIN_PANEL_ORIGIN = core;
    await page.route(core + '/admin', (route) =>
      route.fulfill({ path: join(dist, 'index.html') }),
    );
    await page.goto(core + '/admin');
    const signIn = page.getByRole('button', { name: 'Entrar', exact: true });
    await signIn.waitFor();
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert.equal(
        await page.locator('html').evaluate((el) => el.scrollWidth),
        width,
      );
    }
    await page.getByLabel('Usuário').fill(directUser.login);
    await page.getByLabel('Senha').fill(directUser.password);
    await signIn.click();
    await page.getByRole('button', { name: 'Sistemas' }).click();
    await page.locator('article').getByText('Sistema Piloto').waitFor();
    await page.reload();
    await page.getByRole('button', { name: 'Sair do painel' }).click();
    await signIn.waitFor();
    await page.reload();
    await signIn.waitFor();
    console.log(
      'Chromium: login direto, 5 larguras, persistência, logout e recarga OK',
    );
    assert.deepEqual(errors, []);
    console.log(
      'Chromium: cadastro, upload, publicação, recarga, 5 larguras, 2 temas, saída e reentrada',
    );
  } finally {
    await browser.close();
  }
}
