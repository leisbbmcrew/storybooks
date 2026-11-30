# Storybooks

App web in stile Storytel, in italiano: carichi libri (EPUB, TXT, HTML, Markdown), finiscono nella libreria e li ascolti con una bella voce.

**Database: un gruppo Telegram.** Il browser parla direttamente con Telegram (stesso metodo di carmamedical): niente Worker, niente bot, niente Cloudflare. Ogni libro è un messaggio con un file `bXXXX.json` e una didascalia con titolo, autore, generi, durata, lingua e trama. Il catalogo è l'elenco dei messaggi del gruppo.

## Cartelle
- `docs/` – il sito (GitHub Pages: Settings → Pages → Branch `main`, cartella `/docs`)
  - `index.html`, `style.css`, `app.js` – interfaccia, lettore, importazione
  - `storage.js`, `telegram.js`, `telegram-config.js`, `telegram-lib.js` – Telegram
  - `audio.js` – audiolibri: formati, tag, capitoli, divisione in partizioni
  - `piper.js`, `piper/` – voci offline Piper · `kokoro.js`, `kokoro/` – audiolibri Kokoro
  - `sw.js`, `manifest.webmanifest`, icone – funzionamento offline e installazione come app
- `.github/workflows/` – azioni manuali per ricompilare le librerie (di solito non servono)

## Configurazione
1. my.telegram.org → «API development tools» → crea un'app → scrivi `api_id` e `api_hash` in `docs/telegram-config.js`.
2. `TG_CHANNEL` è il nome esatto del gruppo («Storybooks»). L'account con cui accedi deve esserne proprietario o amministratore.
3. Al primo avvio su ogni dispositivo l'app chiede numero e codice Telegram; la sessione resta nel browser («Impostazioni → Collegamento» per uscire).
4. Nota: `api_hash` è leggibile da chiunque apra il sito. Da solo non dà accesso a nulla, ma non condividerlo e non incollare mai sessioni in chat.

## Funzioni
- **Home**: ricerca, filtri per genere e durata, «Continua ad ascoltare», scaffali Recenti / Scaricati / per genere.
- **Libreria**: filtri (In corso, Scaricati, Finiti, Con audio) e ordinamento; barra di avanzamento e segno di «finito» sulle copertine.
- **Scheda libro**: trama, genere, durata, capitoli; Riproduci / Scarica per l'uso offline; modifica di titolo e autore, «segna come finito», azzera avanzamento, elimina (con conferma).
- **Lettore**: tempo rimanente, velocità da 0,75× a 2×, timer di spegnimento anche «a fine capitolo», elenco capitoli, scorciatoie da tastiera (Spazio, ←/→, Maiusc+←/→, Esc), controlli nella schermata di blocco.
- **Audiolibri** (scheda dedicata): carichi file audio in MP3, M4A, M4B, WAV, FLAC, OGG, Opus, AAC, WebM: un file per capitolo oppure un file unico (anche M4B con capitoli). Titolo, autore e copertina si leggono dai tag; poi si cercano genere e trama come per i libri.
  - **Più file = un solo audiolibro**: scegli tutti i file insieme (oppure «Cartella», anche con CD1/CD2 dentro). Diventano un unico audiolibro, nell'ordine dei numeri nel nome (2 prima di 10) o, se tutti i file li hanno, dei numeri di traccia/disco nei tag. Prima di caricare vedi l'elenco: puoi passare da «Ordina per nome» a «Per numero di traccia» o correggere a mano con ↑↓. Se dimentichi un file: «⋯ → Aggiungi altri file» sull'audiolibro li mette in fondo (se l'aggiunta fallisce, i file nuovi vengono tolti e il libro resta com'era).
  - **Partizioni**: se l'audiolibro supera **200 MB** viene diviso; ogni partizione finisce a **fine capitolo** e non supera mai **300 MB**. Un capitolo più grande di 300 MB (o un file senza capitoli) si taglia ogni ~300 MB. Si dividono senza ricodificare MP3, WAV e MP4/M4A/M4B; gli altri formati (FLAC, OGG, Opus, AAC) si caricano interi (Telegram accetta fino a 2 GB per file).
  - Su Telegram ogni partizione è un messaggio `t<id>_NNN.<ext>` e la scheda è `<id>.json` (capitoli, durate, partizioni). I file partono per primi e la scheda per ultima: un caricamento interrotto non lascia nulla.
  - Il lettore passa da solo da un capitolo all'altro e da una partizione alla successiva (quella dopo si scarica in anticipo a metà della corrente), ricorda il punto in cui eri e ha timer, velocità e comandi nella schermata di blocco.
- **Raccolte** (serie, es. «Harry Potter»): raggruppano e ordinano **libri e audiolibri insieme**. Si creano da Libreria → Raccolte → «+ Nuova» (scrivi il nome e premi «Seleziona quelli che corrispondono al nome»: i titoli con quelle parole salgono in cima) oppure da «⋯ → Aggiungi a una raccolta» su qualsiasi libro. Nella pagina della raccolta: «Continua» riprende dal primo elemento iniziato, «Modifica» sposta con ↑↓ o toglie, «⋯» rinomina, ordina A–Z o elimina (i libri restano). Se ascolti dalla pagina di una raccolta, a fine libro parte da solo il successivo non finito. Le raccolte compaiono anche in Home e nella ricerca. Su Telegram ogni raccolta è un piccolo file `r<id>.json` (nome + ordine); le modifiche fatte offline si inviano appena torna internet.
- **Scarica (libri e audiolibri)**: scegli **da quale capitolo e quanti capitoli** scaricare, oppure **tutto il libro**; vedi quanti file servono e quanto spazio occupano. Per gli audiolibri si scaricano le partizioni che contengono i capitoli scelti; per i libri il testo si scarica sempre intero (pochi KB) e la scelta riguarda l'audio narrato. Si può scaricare altro in un secondo momento: sulla copertina il segno verde = tutto, ambra = in parte.
- **Aggiungere libri**: pulsante «Aggiungi» o trascinando i file sulla pagina; avviso se il libro c'è già.
- **Impostazioni**: tema chiaro/scuro/automatico, voce e velocità, stato Telegram, spazio usato, rimozione dei download e delle voci offline.
- **Installabile** come app (Aggiungi a schermata Home) e utilizzabile offline per i libri scaricati.

## Voci
- **Voce del dispositivo** (consigliate Edge «Natural» o le voci Premium di iOS/Android).
- **Piper** (Paola, Riccardo): offline, il modello si scarica una volta (28–64 MB).
- **Kokoro** (Sara, Nicola): non legge dal vivo; genera l'intero libro una volta, lo salva sul dispositivo e lo ascolti da lì (Libro → ⋯ → Audiolibro con voce Kokoro).
- **MP3 del narratore** (progetto narratore-libri): «Aggiungi audio» abbina `001.mp3`, `002.mp3`… ai capitoli.

## Manutenzione
- Se aggiorni `telegram-lib.js` o i file in `piper/` e `kokoro/`, cambia il numero della cache in `docs/sw.js` (`sb-shell-v8` → `v9`…).
- Componenti pesanti rigenerabili da GitHub → Actions: «Crea libreria Telegram», «Prepara Piper», «Prepara Kokoro».
- Telefono e PC hanno punti di ascolto separati (salvati nel browser). PDF non supportati.
- Il catalogo legge fino a 10.000 messaggi del gruppo: ogni partizione audio è un messaggio, quindi con molti audiolibri da tanti piccoli file l'elenco richiede qualche secondo in più (con pochi file grandi, no).
- Non si può ascoltare in streaming senza scaricare: ogni partizione si scarica da Telegram per intero prima di partire (max 300 MB). Per questo conviene usare «Scarica» prima di un viaggio.
