# Atletikum

Atletikum je gamificirana fitness aplikacija za praćenje treninga, napretka i edukacije. Izgrađena je na MERN stacku (MongoDB, Express, React, Node.js) s XP/level sustavom, nizovima (streak), bedževima, zapisima treninga, bazom znanja s kvizovima i admin panelom.

---

## Analitika i praćenje pogrešaka

Upute za uključivanje Sentryja, PostHoga i Web Vitals mjerenja dostupne su u [vodiču za konfiguraciju](TELEMETRY.md).

## Tehnologije

### Frontend

| Tehnologija                 | Opis                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| **React 19**                | Glavna UI biblioteka za izgradnju korisničkog sučelja s komponentama                      |
| **TypeScript**              | Dodaje statičko tipiziranje JavaScriptu za sigurniji i pouzdaniji kod                     |
| **Vite**                    | Brzi build alat i dev server s hot module replacement (HMR)                               |
| **Mantine UI v8**           | Biblioteka gotovih UI komponenti (gumbi, modali, forme, tablice, grafovi, notifikacije)   |
| **TanStack React Query v5** | Upravljanje server stanjem — automatsko cachiranje, refetchanje i sinkronizacija podataka |
| **React Router v7**         | Navigacija između stranica s lazy loadingom i zaštićenim rutama                           |
| **React Hook Form + Zod**   | Upravljanje formama i validacija unosa pomoću shema                                       |
| **Tiptap**                  | WYSIWYG uređivač bogatog teksta za pisanje članaka (linkovi, highlight, poravnanje)       |
| **Recharts**                | Biblioteka za vizualizaciju podataka kroz grafove (workout statistika)                    |
| **Axios**                   | HTTP klijent za komunikaciju s backendom, s JWT interceptorom                             |
| **i18next**                 | Internacionalizacija — svi tekstovi su na hrvatskom jeziku                                |
| **Tabler Icons**            | Biblioteka ikona korištena kroz cijelu aplikaciju                                         |
| **Vitest**                  | Framework za pisanje i pokretanje unit testova                                            |
| **ESLint**                  | Alat za statičku analizu koda i održavanje kvalitete                                      |

### Backend

| Tehnologija            | Opis                                                                  |
| ---------------------- | --------------------------------------------------------------------- |
| **Node.js**            | JavaScript runtime za pokretanje servera                              |
| **Express 5**          | Web framework za REST API s rutama, middleware-om i kontrolerima      |
| **MongoDB + Mongoose** | NoSQL baza podataka s ODM-om za definiranje shema i modela            |
| **JWT (jsonwebtoken)** | Token-bazirana autentikacija korisnika                                |
| **Bcryptjs**           | Hashiranje lozinki za sigurno pohranjivanje                           |
| **Helmet**             | Postavljanje sigurnosnih HTTP zaglavlja                               |
| **express-rate-limit** | Ograničavanje broja zahtjeva (rate limiting) za zaštitu od zlouporabe |
| **Cloudinary**         | Opcionalni cloud storage za slike članaka                             |
| **Multer**             | Middleware za upload datoteka                                         |
| **sanitize-html**      | Sanitizacija HTML sadržaja protiv XSS napada                          |
| **Jest**               | Framework za pisanje i pokretanje testova na backendu                 |

---

## Ekrani aplikacije

### Javni ekrani (bez prijave)

#### Prijava (`/login`)

Ekran za prijavu korisnika s korisničkim imenom i lozinkom. Sadrži link za zaboravljenu lozinku i link za registraciju novih korisnika.

#### Registracija (`/register`)

Forma za kreiranje novog korisničkog računa. Korisnik unosi korisničko ime, email i lozinku, odabire fokus treninga (npr. snaga, hipertrofija) i željenu frekvenciju treninga (0-7 dana tjedno) pomoću slidera.

#### Dobrodošlica (`/dobrodosli`)

Ekran koji se prikazuje nakon uspješne registracije. Predstavlja 6 glavnih značajki aplikacije: praćenje treninga, XP sustav, baza znanja, postignuća, ljestvica i osobni rekordi.

#### Zaboravljena lozinka (`/zaboravljena-lozinka`)

Forma za zahtjev za resetiranje lozinke putem korisničkog imena i emaila.

#### Resetiranje lozinke (`/reset-lozinka/:token`)

Forma za postavljanje nove lozinke putem tokena primljenog emailom.

---

### Zaštićeni ekrani (nakon prijave)

#### Pregled / Dashboard (`/pregled`)

Glavni hub aplikacije. Prikazuje:

- Pozdravnu poruku i mrežu statistika (level, XP, streak)
- Vizualizaciju XP napretka
- Karticu tjednog cilja s AI preporukama
- Karticu za nastavak učenja (nedovršeni članci)
- Karticu za ponavljanje (članci spremni za ponovni kviz)
- Osobne rekorde (personal bests)
- Istaknute članke
- Predloženi trening
- Brzi odabir vježbi

#### Zapis treninga (`/zapis-treninga`)

Ekran s dva taba:

- **Treninzi**: Pregledavanje predloženih treninga i kreiranje vlastitih treninga
- **Zapisi treninga**: Povijest završenih treninga s grafovima i statistikama performansi

#### Praćenje treninga (`/zapis-treninga/:id`)

Puni ekran za praćenje aktivnog treninga:

- Prikaz vježbi jednu po jednu s detaljima u modalu
- Unos setova, ponavljanja, težine i RPE-a za svaku vježbu
- Pregled zarađenog XP-a u stvarnom vremenu
- Praćenje osobnih rekorda (PB)

#### Baza znanja / Edukacija (`/edukacija`)

Hub za učenje i edukaciju:

- Mreža kartica članaka (responzivno: 1-3 stupca)
- Filtriranje po tagovima/kategorijama
- Prebacivanje između svih članaka i spremljenih članaka
- Sustav bookmarkova i praćenje statusa dovršenosti

#### Detalj članka (`/edukacija/:id`)

Prikaz pojedinog članka:

- Zaglavlje s naslovom, autorom, datumom, napretkom i bookmarkom
- Naslovna slika i bogati HTML sadržaj
- Sažetak akcijskih koraka
- Gumb "Označi kao pročitano" koji nakon klika mijenja stanje u "Pročitano"
- Kartica izvora s URL-om
- Sekcija kviza (ako je dostupan)
- Povezani članci (carousel)
- Povezane vježbe

#### Kviz (`/edukacija/:id/kviz`)

Interaktivni kviz vezan uz članak:

- Prikaz pitanja jedno po jedno
- Višestruki izbor odgovora
- Cooldown sustav (npr. 24h između pokušaja)
- Povratak na članak

#### Ljestvica (`/ljestvica`)

Natjecateljska rang lista korisnika:

- Podij za top 3 korisnika
- Tablica svih korisnika s rangom
- Istaknut rang trenutnog korisnika
- Klik na korisnika otvara njegov profil

#### Admin panel (`/upravljanje`)

Panel za upravljanje sadržajem (dostupan samo adminima):

- **Tab Vježbe**: Kreiranje, uređivanje i brisanje vježbi s mišićnim grupama
- **Tab Edukacija**: Kreiranje, uređivanje i brisanje članaka s naslovnim slikama, sadržajem i kviz pitanjima
- **Tab Treninzi**: Kreiranje, uređivanje i brisanje predložaka treninga s dodijeljenim vježbama

#### Profil (`/profil`)

Korisnički profil:

- Avatar s inicijalima
- Prikaz levela i ukupnog XP-a
- Popis postignuća / bedževa
- Sigurnosne postavke (promjena lozinke)

#### Slavlje (`/slavlje`)

Animirani ekran slavlja nakon završenog treninga ili kviza:

- Confetti animacija
- Prikaz zarađenog XP-a (s podjelom na Brain XP i Body XP za treninge)
- Ring grafikon napretka levela
- Kartice novoosvojenih postignuća
- Ostvareni osobni rekordi
- Navigacija natrag na dashboard ili prethodnu sekciju

---

## Ključne značajke

- **Gamifikacija**: XP za svaki trening (Body XP) i kviz (Brain XP), sustav levelanja
- **Dnevni niz (Streak)**: Nagrađuje konzistentnost treniranja
- **Postignuća / Bedževi**: Otključavaju se na određenim miljokamenima
- **Osobni rekordi**: Automatska detekcija PB-a s karticama slavlja
- **Pametne preporuke**: AI predlaže sljedeći trening, članke za čitanje i kvizove za ponavljanje
- **Bogati sadržaj**: WYSIWYG editor za članke, podrška za slike (Cloudinary ili lokalno)
- **Kviz sustav**: Višestruki izbor s cooldownom i praćenjem napretka
- **Vlastiti treninzi**: Korisnici mogu kreirati vlastite predloške treninga
- **Natjecateljska ljestvica**: Globalni rang po ukupnom XP-u
- **Admin alati**: Potpuni CRUD za vježbe, članke i treninge
- **Tamna/Svijetla tema**: Prebacivanje putem navigacijske trake
- **Responzivni dizajn**: Hamburger izbornik, responzivne mreže
- **Hrvatski jezik**: Cjelokupno sučelje je na hrvatskom

---

### Spremanje treninga bez mreže

Već otvoren trening može se završiti i nakon prekida veze. Izmjene se odmah spremaju u `localStorage`. Pri završetku se serije i ključ zahtjeva spremaju u IndexedDB prije slanja. Red čekanja odvojen je po korisniku i ne sadrži token. Ako IndexedDB nije dostupan, pokušajte ponovno ručno iz lokalnog nacrta.

Aplikacija pokušava poslati trening nakon provjere prijave, pri povratku veze i svake minute dok je otvorena. Nepotvrđeni zahtjev zadržava isti ključ i nakon 24 sata. Nakon konačnog odbijanja podaci se vraćaju na uređivanje. Ako već postoji noviji nacrt istog treninga, stariji čeka dok se ne oslobodi mjesto.

Za otvaranje aplikacije i učitavanje treninga potrebna je mreža. Dnevna ograničenja i datum zapisa određuju se na poslužitelju pri prvom uspješnom spremanju (UTC).

## API konfiguracija

Frontend API pozivi koriste `VITE_API_BASE_URL`.

- Lokalni fallback (ako varijabla nije postavljena): `http://localhost:5001/api/v1`
- Produkcijski primjer: `VITE_API_BASE_URL=https://your-backend-domain/api/v1`

Za backend na Vercelu koristite korijenski direktorij `server` i Node.js 24. Postavite `CLIENT_URL` na točan origin frontenda (npr. `https://atletikum-e623.vercel.app`) bez putanje. Skripta `npm run vercel-build` prevodi poslužitelj u JavaScript u direktoriju `dist`. Funkcija `api/index.js` učitava `dist/index.js`. Integracijski testovi automatski pokreću isti postupak i provjeravaju prijavu s isključenom podrškom za izravno učitavanje TypeScript datoteka.

## Provjere prije spajanja

GitHub Actions pokreće provjere za svaki pull request. Lokalni poslužitelj izravno učitava TypeScript datoteke iz modula za treninge i napredak. Za lokalno pokretanje upotrijebite Node.js 24 i pokrenite sljedeće naredbe iz korijena projekta.

```sh
npm ci
npm ci --prefix server
npm ci --prefix client
npm run typecheck --prefix server
npm test --prefix server -- --runInBand
npm run test:integration --prefix server
npm run lint --prefix client
npm test --prefix client
npm run build --prefix client
npx playwright install chromium
npm run test:browser --prefix client
```

Integracijski testovi pokreću zaseban MongoDB replica set s privremenim podacima. Pri prvom pokretanju preuzimaju MongoDB 8.0.11. Ako je MongoDB već instaliran, postavite `MONGOMS_SYSTEM_BINARY` na putanju do izvršne datoteke `mongod`. Testovi se ne spajaju na bazu iz `MONGO_URI`.

Test u Chromiumu pokreće izgrađenu aplikaciju s lokalnim odgovorima API-ja. Provjerava ostaje li trening spremljen na uređaju nakon prekida veze i može li korisnik ponoviti slanje s istim identifikatorom.

## Redis i katalog vježbi

Bez `REDIS_URL` sve se čita iz MongoDB-a. Za uključivanje predmemorije postavite `REDIS_URL` na adresu Redis poslužitelja (`rediss://` za TLS). Odaberite različit `CACHE_NAMESPACE` za svaku bazu koja dijeli Redis i isti naziv za sve instance API-ja i skripte za tu bazu. Zadana vrijednost je `NODE_ENV`.

Predmemorira se samo zajednički popis vježbi na najviše 60 sekundi. Promjene vježbi kroz API ili skriptu za unos brišu spremljeni popis. Redis mora podržavati `GET`, `SET`, `DEL` i `EVAL`. Ako Redis ne odgovara, API nastavlja raditi s MongoDB-om. Ako brisanje ne uspije, stari podaci mogu ostati do isteka predmemorije. Za isključivanje uklonite `REDIS_URL` i ponovno pokrenite API.

CI koristi Redis 7. Za lokalnu provjeru postavite `TEST_REDIS_URL` na zasebnu testnu instancu i pokrenite `npm run test:redis --prefix server`. Test koristi nasumičan naziv ključa i ne čita produkcijski `REDIS_URL`.

## Istek dnevnog niza

Node poslužitelj provjerava nizove pri pokretanju i svaki dan u 02:00 UTC. Na Vercelu raspored određuje `server/vercel.json`. Prije produkcijske objave u postavkama projekta za backend postavite `CRON_SECRET` na zasebnu nasumičnu vrijednost od barem 16 znakova. Vercel je šalje u zaglavlju `Authorization`. Bez odgovarajuće vrijednosti ruta `GET /api/cron/streak-expiration` vraća 401. Ponovljeno pokretanje ne mijenja već poništene nizove.

### Zasebni proces za istek nizova

Zadani način rada je `STREAK_SCHEDULER=default`. Za izdvajanje zadatka pokrenite jednu stalnu instancu naredbom `npm run worker --prefix server` s varijablama `STREAK_SCHEDULER=worker`, `NODE_ENV` i istim `MONGO_URI` kao API. Po želji dodajte `SENTRY_DSN`. Proces ne otvara HTTP port i ne zahtijeva Redis. Uključite automatsko ponovno pokretanje procesa na platformi za hosting.

Nakon prve poruke `[StreakExpirationJob] Reset` postavite `STREAK_SCHEDULER=worker` i na API-ju. Time se isključuje ugrađeni raspored, a autorizirani Vercel poziv vraća 204 bez izmjena. Proces provjerava nizove pri pokretanju i u 02:00 UTC. Nakon pogreške ponavlja pokušaj za 5 pa za 30 sekundi. Pratite dnevnu poruku i greške u Sentryju. Za povratak prvo vratite API na `default`, zatim zaustavite zasebni proces.

## Integritet podataka i nadogradnja baze

Prije objave nove verzije provjerite da `MONGO_URI` pokazuje na odgovarajući MongoDB replica set. Naredbe pokrenite iz korijena projekta. Prvo ih isprobajte na kopiji baze.

1. `npm run db:verify --prefix server` čita definicije jedinstvenih indeksa i prijavljuje što nedostaje.
2. `npm run db:migrate --prefix server` pokreće migraciju `001-integrity-indexes`. Nakon provjere svih novih indeksa uklanja stari globalni jedinstveni indeks `idempotencyKey_1` za treninge. Ključ je sada jedinstven po korisniku i vrsti zapisa. U slučaju sukoba ili duplikata pregledajte prijavljene zapise prije ponavljanja migracije. Migracija ne briše korisničke podatke.
3. Ponovite `db:verify` prije puštanja prometa. U produkciji aplikacija ne stvara indekse pri pokretanju.
4. Pokrenite `npm run audit:xp --prefix server` za provjeru stanja XP-a, kategorija i razina. Naredba samo čita podatke i vraća izlazni kod 1 ako otkrije odstupanja. Stariji računi mogu imati XP iz razdoblja prije uvođenja evidencije. Prije ispravaka pregledajte povijest. Naredbu možete pokretati i iz rasporeda zadataka.

### Ponovljeni zahtjevi i pogreške

Za spremanje treninga i predaju kviza pošaljite `X-Idempotency-Key` s jedinstvenim identifikatorom pokušaja. Pri ponavljanju zadržite isti ključ i sadržaj. Poslužitelj vraća spremljeni rezultat bez ponovne dodjele XP-a. Promjena sadržaja uz isti ključ vraća HTTP 409 i `SUBMISSION_CONFLICT`. Za stare treninge bez sažetka zahtjeva provjerava se samo identifikator treninga. Klijenti bez ključa zadržavaju prethodno ponašanje.

JSON odgovor na pogrešku sadrži `status`, `message`, `code`, `retryable` i `requestId`. Isti identifikator nalazi se u zaglavlju `X-Request-Id` i zapisniku poslužitelja. Ograničenje broja zahtjeva (`RATE_LIMITED`) razlikuje se od dnevnog ograničenja treninga i čekanja na novi pokušaj kviza.

Dnevna ograničenja računaju se od ponoći UTC. Tjedan počinje ponedjeljkom u 00:00 UTC. Preporuke i plan broje dane s aktivnošću, dok graf učestalosti broji sve treninge.
