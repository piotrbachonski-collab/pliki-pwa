# Pliki – menedżer plików dla Chromebooka (PWA)

Aplikacja w czystym HTML/CSS/JS (bez kompilacji). Działa w Chrome na ChromeOS, Windows, macOS i Linuksie.

## Funkcje
- **Ekran Start** (jak „Strona główna” w Eksploratorze Windows): przypięte foldery, miejsca i ostatnie pliki
- **Drzewo folderów** w panelu bocznym – rozwijane podfoldery (strzałka lub ←/→), zaznacza bieżący folder
- **Przypinanie folderów i plików** osobno do panelu bocznego i do ekranu Start (prawy przycisk → Przypnij do panelu bocznego / Przypnij do Startu)
- **Odświeżanie** – przycisk na górnym pasku lub Ctrl+R
- **Wyszukiwanie w podfolderach** (Ctrl+F): wyniki z bieżącego folderu i wszystkich folderów podrzędnych, bez rozróżniania wielkości liter i polskich znaków; na ekranie Start – we wszystkich miejscach
- **Przenoszenie plików Google** (.gdoc, .gsheet…) między folderami Dysku Google – w widoku dwupanelowym (F6), przeciąganiem z Shift lub Wytnij/Wklej; aplikacja nie pozwala przenieść ich poza Dysk (dokument mógłby zostać usunięty)
- **Sortowanie** według nazwy, typu, daty modyfikacji lub rozmiaru – przycisk w pasku, w obu widokach
- Pliki Google otwierane w zainstalowanej aplikacji Dokumenty Google, w osobnym oknie albo w karcie (wybór w „Połączenie z Google”)
- Przeglądanie folderów z dysku (File System Access API) – „Miejsca” są zapamiętywane
- Widok listy i siatki w stylu Dysku Google – miniatury z zawartością: zdjęcia, pierwsza klatka wideo, pierwsza strona PDF, dokumenty Word/Excel/PowerPoint, pliki tekstowe, Dokumenty Google
- Ikony typów plików jak na Dysku Google, **kolory folderów** (prawy przycisk → Kolor folderu)
- Własne nazwy i kolory miejsc w panelu bocznym (prawy przycisk → Zmień nazwę / Kolor), np. „Dysk”
- Motyw: automatyczny (jak w systemie), jasny lub ciemny
- **Okno podglądu pod Spacją** (strzałki – następny/poprzedni plik)
- **Widok dwupanelowy** (Ctrl+D): dwa niezależne foldery obok siebie, kopiowanie (F5) i przenoszenie (F6) między panelami, przeciąganie z panelu do panelu
- Podgląd: obrazy, PDF, wideo, audio, tekst/kod – z edycją i zapisem plików tekstowych
- Nowy folder, nowy plik, kopiuj/wytnij/wklej, zmiana nazwy, usuwanie, pobieranie
- Przeciąganie plików z innych aplikacji, przenoszenie do folderów metodą „przeciągnij i upuść”, „Udostępnij…” w menu pliku
- Menu kontekstowe (prawy przycisk / długie przytrzymanie w trybie tabletu), jasny i ciemny motyw
- Działa offline (service worker), instaluje się jako aplikacja

### Google
- Pliki Google z Dysku na Chromebooku (.gdoc, .gsheet, .gslides…) otwierają się dwuklikiem i mają podgląd (gdy Chrome jest zalogowany na to konto Google).
- **Tryb szybki** (bez konfiguracji): „Nowy dokument / arkusz / prezentacja / formularz / rysunek” otwiera nowy plik na zalogowanym koncie Google.
- **Po połączeniu z Google** (własny identyfikator klienta OAuth, zakres `drive.file`):
  - nadawanie nazwy nowemu plikowi i wybór folderu na Dysku,
  - **w folderze na Dysku Google** nowy dokument powstaje bezpośrednio w tym folderze jako zwykły plik `.gdoc` / `.gsheet` / `.gslides` (aplikacja poprosi wtedy jednorazowo o zgodę na zapis na Dysku),
  - w folderze poza Dyskiem (np. Pobrane) zapisywany jest **skrót** (`*.gdoc.html` itp.) – dwuklik otwiera dokument,
  - **Pliki Word, Excel i PowerPoint otwierane bezpośrednio w Dokumentach / Arkuszach / Prezentacjach Google – bez konwersji** (tryb zgodności z Office; zmiany zapisują się w tym samym pliku .docx/.xlsx/.pptx na Dysku). Dwuklik lub „Otwórz w Dokumentach Google”; plik spoza Dysku można przesłać jako kopię w oryginalnym formacie. Do wyłączenia w „Połączenie z Google”.
  - **„Otwórz jako Dokument Google”** – konwersja .docx/.odt/.txt/.md → Dokument, .xlsx/.csv → Arkusz, .pptx → Prezentacja,
- **Otwieranie w aplikacji Dokumenty Google**: w trybie „W aplikacji Dokumenty Google” plik otwiera się zwykłym linkiem, więc ChromeOS może przekazać go do zainstalowanej aplikacji (Ustawienia → Aplikacje → Dokumenty → *Otwieraj obsługiwane linki*). Arkusze i Prezentacje wymagają osobno zainstalowanych aplikacji.

## Otwórz za pomocą → Pliki
Po instalacji aplikacja pojawia się w systemowym menu **Otwórz za pomocą** dla zdjęć, wideo, muzyki, PDF, plików tekstowych i dokumentów Office. Plik otwiera się w oknie podglądu (strzałki – kolejne pliki).
Aby ustawić ją jako domyślną dla danego typu: w systemowej aplikacji Pliki kliknij plik prawym przyciskiem → **Otwórz za pomocą** → **Zmień domyślną**.

## Skróty klawiszowe
| Klawisz | Działanie |
|---|---|
| Enter / dwuklik | Otwórz |
| Spacja | Podgląd w osobnym oknie (← → kolejne pliki, Spacja/Esc zamyka) |
| Ctrl+C / Ctrl+X / Ctrl+V | Kopiuj / wytnij / wklej |
| F2 lub Ctrl+Enter | Zmień nazwę |
| Delete lub Alt+Backspace | Usuń |
| Alt+↑ lub Backspace | Folder wyżej |
| Ctrl+Shift+N | Nowy folder |
| Ctrl+F | Szukaj |
| Ctrl+P | Panel podglądu |
| Ctrl+R | Odśwież |
| Ctrl+D | Widok dwupanelowy włącz/wyłącz |
| Tab | Przełącz aktywny panel |
| F5 / F6 | Kopiuj / przenieś do drugiego panelu |
| Przeciągnij do drugiego panelu | Kopiuj (z Shift – przenieś) |
| Ctrl+S | Zapisz edytowany plik |

## Uruchomienie
Aplikacja musi być serwowana przez HTTPS (lub `localhost`). Najprościej: GitHub Pages
(wgraj zawartość folderu do repozytorium → Settings → Pages → gałąź `main`).
Następnie otwórz adres w Chrome i kliknij ikonę „Zainstaluj” w pasku adresu.

Lokalnie: `python3 -m http.server 8000` i `http://localhost:8000` (`?demo` dodaje folder testowy w pamięci przeglądarki).

## Uwagi
- Chrome nie pozwala wybrać niektórych folderów systemowych (np. całego katalogu domowego) – wybierz podfolder.
- Po ponownym uruchomieniu Chrome może poprosić o ponowne zezwolenie na dostęp do folderu (kliknij go na liście „Miejsca”).
- Pliki usuwane są trwale (API przeglądarki nie daje dostępu do kosza systemu).

## Biblioteki
- [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0) – miniatury PDF, w folderze `vendor/pdfjs`.
