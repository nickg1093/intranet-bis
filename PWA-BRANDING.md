# Logo PWA · Intranet Navigazione

Il simbolo unisce la sagoma i-ship del progetto locale TPL Venezia con due onde azzurre/blu disegnate per questa app. Il riferimento visivo al mondo Alilaguna è nelle onde; non sono inclusi il logotipo o il nome aziendale e rimangono gli avvisi di indipendenza.

## File sorgente e varianti
- public/icons/app-icon.svg: sorgente vettoriale per barra, accesso e browser.
- public/icons/app-icon-maskable.svg: fondo pieno per le maschere di sistema.
- PNG 192 e 512: launcher compatibili; PNG maskable 512 per Android.
- apple-touch-icon.png: 180 pixel, fondo pieno e angoli affidati a iOS.
- favicon-32.png: variante per schede browser.

La grafica è statica, locale e senza font, immagini remote o JavaScript. I formati PNG sono già generati: non serve alcun nuovo pacchetto per npm install o per Render. Il manifest mantiene lo stesso start_url e un id equivalente alla precedente identità implicita. Il cambio di icona delle app già installate dipende anche dall’aggiornamento del sistema/browser.

Per rigenerare i PNG dopo aver modificato gli SVG, installare il renderer nella sola cartella ignorata work/icon-tools:

    npm install --prefix work/icon-tools --no-save --ignore-scripts --package-lock=false @resvg/resvg-js@2.6.2
    node scripts/build-pwa-icons.mjs

Le risorse versione 2 vengono precaricate dal service worker v46. Nessuna vista privata o API viene aggiunta alla cache.
