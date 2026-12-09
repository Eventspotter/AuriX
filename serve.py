#!/usr/bin/env python3
import atexit
import http.server
import json
import mimetypes
import os
import re
import shutil
import socketserver
import tempfile
import urllib.parse
import urllib.request
import uuid

SESSION_TMP_DIR = os.path.join(tempfile.gettempdir(), 'aurix_yt_session')
os.makedirs(SESSION_TMP_DIR, exist_ok=True)


def _cleanup_session_dir():
    try:
        if os.path.exists(SESSION_TMP_DIR):
            shutil.rmtree(SESSION_TMP_DIR, ignore_errors=True)
    except Exception:
        pass


atexit.register(_cleanup_session_dir)


def _clean_yt_title(raw_title):
    if not raw_title:
        return 'UNTITLED TRACK'
    cleaned = re.sub(
        r'\s*[\(\[]\s*(?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|audio|hd|4k|hq|visualizer|explicit|remastered(?:\s*\d+)?)\s*[\)\]]',
        '',
        raw_title,
        flags=re.IGNORECASE,
    )
    return cleaned.strip() or raw_title.strip()


def _clean_yt_artist(raw_artist):
    if not raw_artist:
        return 'Unknown Artist'
    cleaned = re.sub(r'\s*-\s*Topic$', '', raw_artist, flags=re.IGNORECASE)
    return cleaned.strip() or raw_artist.strip()


def _extract_year(info):
    for key in ('release_year',):
        val = info.get(key)
        if val:
            return str(val)[:4]
    for key in ('release_date', 'upload_date'):
        val = info.get(key)
        if val and len(str(val)) >= 4:
            return str(val)[:4]
    return ''


def _fetch_lrclib_lyrics(title, artist, duration=None):
    try:
        q = {'track_name': title, 'artist_name': artist}
        if duration and isinstance(duration, (int, float)) and duration > 0:
            q['duration'] = int(round(duration))
        params = urllib.parse.urlencode(q)
        req = urllib.request.Request(
            f'https://lrclib.net/api/get?{params}',
            headers={'User-Agent': 'AuriX/1.0'}
        )
        with urllib.request.urlopen(req, timeout=6) as resp:
            if resp.status == 200:
                data = json.loads(resp.read().decode('utf-8'))
                if data.get('syncedLyrics'):
                    return data['syncedLyrics']
                if data.get('plainLyrics'):
                    lines = [ln.strip() for ln in data['plainLyrics'].splitlines() if ln.strip()]
                    return '\n'.join(f'[{i*5//60:02d}:{(i*5)%60:02d}.00] {ln}' for i, ln in enumerate(lines))
    except Exception:
        pass

    try:
        params = urllib.parse.urlencode({'q': f'{artist} {title}'})
        req = urllib.request.Request(
            f'https://lrclib.net/api/search?{params}',
            headers={'User-Agent': 'AuriX/1.0'}
        )
        with urllib.request.urlopen(req, timeout=6) as resp:
            if resp.status == 200:
                items = json.loads(resp.read().decode('utf-8'))
                if isinstance(items, list):
                    synced_items = [it for it in items if it.get('syncedLyrics')]
                    if synced_items:
                        if duration and isinstance(duration, (int, float)) and duration > 0:
                            synced_items.sort(key=lambda it: abs((it.get('duration') or duration) - duration))
                        return synced_items[0]['syncedLyrics']
                    for item in items:
                        if item.get('plainLyrics'):
                            lines = [ln.strip() for ln in item['plainLyrics'].splitlines() if ln.strip()]
                            return '\n'.join(f'[{i*5//60:02d}:{(i*5)%60:02d}.00] {ln}' for i, ln in enumerate(lines))
    except Exception:
        pass
    return ''


def _format_duration(seconds):
    if not seconds or not isinstance(seconds, (int, float)):
        return ''
    sec = int(seconds)
    return f'{sec // 60}:{sec % 60:02d}'


def search_yt_tracks(query):
    import yt_dlp

    query = (query or '').strip()
    if not query:
        return []

    ydl_opts = {
        'quiet': True,
        'no_warnings': True,
        'extract_flat': 'in_playlist',
        'noplaylist': True,
    }

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(f'ytsearch6:{query}', download=False)
        entries = info.get('entries') or []

    results = []
    for entry in entries:
        if not entry:
            continue
        vid_id = entry.get('id') or ''
        url = entry.get('url') or entry.get('webpage_url') or (f'https://www.youtube.com/watch?v={vid_id}' if vid_id else '')
        if not url:
            continue
        if not url.startswith('http'):
            url = f'https://www.youtube.com/watch?v={url}'

        raw_title = entry.get('title') or 'Untitled Track'
        raw_artist = entry.get('uploader') or entry.get('channel') or 'Unknown Artist'

        if ' - ' in raw_title:
            parts = raw_title.split(' - ', 1)
            if len(parts) == 2 and parts[0].strip() and parts[1].strip():
                raw_artist = parts[0].strip()
                raw_title = parts[1].strip()

        thumbs = entry.get('thumbnails') or []
        thumb = thumbs[-1].get('url', '') if thumbs else (entry.get('thumbnail') or '')

        results.append({
            'id': vid_id,
            'title': _clean_yt_title(raw_title),
            'artist': _clean_yt_artist(raw_artist),
            'duration': entry.get('duration') or 0,
            'durationText': _format_duration(entry.get('duration')),
            'thumbnail': thumb,
            'url': url,
        })

    return results


def extract_yt_session_track(query):
    import yt_dlp

    query = (query or '').strip()
    if not query:
        raise ValueError('Please enter a YouTube / YT Music URL or song name.')

    is_url = bool(re.match(r'^https?://', query, re.IGNORECASE))
    target = query if is_url else f'ytsearch1:{query}'

    track_id = uuid.uuid4().hex[:10]
    outtmpl = os.path.join(SESSION_TMP_DIR, f'{track_id}.%(ext)s')

    ydl_opts = {
        'format': 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best',
        'noplaylist': True,
        'quiet': True,
        'no_warnings': True,
        'outtmpl': outtmpl,
        'overwrites': True,
    }

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(target, download=True)
        if 'entries' in info and info['entries']:
            info = info['entries'][0]

        downloaded_path = ydl.prepare_filename(info)
        if not os.path.exists(downloaded_path):
            # Fallback: find any file starting with track_id in SESSION_TMP_DIR
            for fname in os.listdir(SESSION_TMP_DIR):
                if fname.startswith(track_id) and not fname.endswith(('.jpg', '.jpeg', '.png', '.webp')):
                    downloaded_path = os.path.join(SESSION_TMP_DIR, fname)
                    break

    if not downloaded_path or not os.path.exists(downloaded_path):
        raise RuntimeError('Could not download audio stream from YouTube.')

    audio_filename = os.path.basename(downloaded_path)

    raw_title = info.get('track') or info.get('title') or 'Untitled Track'
    raw_artist = info.get('artist') or info.get('creator') or info.get('uploader') or info.get('channel') or 'Unknown Artist'

    # If title is "Artist - Song" and no explicit track tag was provided, split it cleanly
    if not info.get('track') and ' - ' in raw_title:
        parts = raw_title.split(' - ', 1)
        if len(parts) == 2 and parts[0].strip() and parts[1].strip():
            raw_artist = parts[0].strip()
            raw_title = parts[1].strip()

    title = _clean_yt_title(raw_title)
    artist = _clean_yt_artist(raw_artist)
    album = info.get('album') or 'Single'
    year = _extract_year(info) or '2026'

    # Download thumbnail locally to avoid Three.js CORS tainting
    art_url = ''
    thumb_url = info.get('thumbnail')
    if not thumb_url and info.get('thumbnails'):
        thumb_url = info['thumbnails'][-1].get('url')

    if thumb_url:
        try:
            req = urllib.request.Request(thumb_url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=8) as resp:
                ctype = resp.headers.get('Content-Type', 'image/jpeg')
                ext = '.png' if 'png' in ctype else ('.webp' if 'webp' in ctype else '.jpg')
                art_filename = f'{track_id}_art{ext}'
                art_path = os.path.join(SESSION_TMP_DIR, art_filename)
                with open(art_path, 'wb') as f:
                    f.write(resp.read())
                art_url = f'/api/yt-media/{art_filename}'
        except Exception:
            art_url = ''

    synced_lyrics = _fetch_lrclib_lyrics(title, artist, info.get('duration'))

    return {
        'id': f'yt-{track_id}',
        'title': title.upper(),
        'artist': artist,
        'album': album,
        'year': year,
        'genre': 'AuriX Session',
        'audioSrc': f'/api/yt-media/{audio_filename}',
        'artFile': art_url,
        'artDataUrl': art_url,
        'accent': '#3c3c3c',
        'textColor': '#ffffff',
        'bgColor': '#101010',
        'syncedLyrics': synced_lyrics,
        'isCustom': True,
        'isSessionOnly': True,
    }


class RangeHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    """Simple HTTP request handler with byte range support and YT session extraction API."""

    def _send_json(self, status_code, payload):
        body = json.dumps(payload).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == '/api/yt-search':
            try:
                content_len = int(self.headers.get('Content-Length', '0'))
                raw_body = self.rfile.read(content_len) if content_len > 0 else b'{}'
                data = json.loads(raw_body.decode('utf-8'))
                query = data.get('query', '')
                results = search_yt_tracks(query)
                self._send_json(200, {'ok': True, 'results': results})
            except Exception as exc:
                self._send_json(400, {'ok': False, 'error': str(exc)})
            return

        if parsed.path == '/api/yt-extract':
            try:
                content_len = int(self.headers.get('Content-Length', '0'))
                raw_body = self.rfile.read(content_len) if content_len > 0 else b'{}'
                data = json.loads(raw_body.decode('utf-8'))
                query = data.get('query', '')
                song = extract_yt_session_track(query)
                self._send_json(200, {'ok': True, 'song': song})
            except Exception as exc:
                self._send_json(400, {'ok': False, 'error': str(exc)})
            return

        self.send_error(404, 'Endpoint not found')

    def translate_path(self, path):
        parsed = urllib.parse.urlparse(path)
        if parsed.path.startswith('/api/yt-media/'):
            rel = parsed.path[len('/api/yt-media/'):]
            safe_name = os.path.basename(urllib.parse.unquote(rel))
            return os.path.join(SESSION_TMP_DIR, safe_name)
        return super().translate_path(path)

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        if ext == '.m4a':
            return 'audio/mp4'
        if ext == '.webm':
            return 'audio/webm'
        if ext == '.opus':
            return 'audio/opus'
        if ext == '.webp':
            return 'image/webp'
        guessed = mimetypes.guess_type(path)[0]
        return guessed or super().guess_type(path)

    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            return super().send_head()

        try:
            f = open(path, 'rb')
        except OSError:
            self.send_error(404, "File not found")
            return None

        fs = os.fstat(f.fileno())
        total_size = fs[6]

        range_header = self.headers.get('Range')
        if not range_header:
            self.send_response(200)
            self.send_header("Content-type", self.guess_type(path))
            self.send_header("Content-Length", str(total_size))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Last-Modified", self.date_time_string(fs.st_mtime))
            ext = os.path.splitext(path)[1].lower()
            if ext in ('.png', '.jpg', '.jpeg', '.webp', '.woff2', '.avif', '.svg', '.mp3', '.m4a'):
                self.send_header("Cache-Control", "public, max-age=3600")
            else:
                self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
            self.end_headers()
            return f

        match = re.match(r'^bytes=(\d*)-(\d*)$', range_header.strip())
        if not match:
            self.send_error(416, "Requested Range Not Satisfiable")
            f.close()
            return None

        start_str, end_str = match.groups()
        if start_str:
            start = int(start_str)
            end = int(end_str) if end_str else total_size - 1
        elif end_str:
            start = total_size - int(end_str)
            end = total_size - 1
        else:
            start = 0
            end = total_size - 1

        if start >= total_size or end >= total_size or start > end:
            self.send_error(416, "Requested Range Not Satisfiable")
            self.send_header("Content-Range", f"bytes */{total_size}")
            self.end_headers()
            f.close()
            return None

        length = end - start + 1
        self.send_response(206)
        self.send_header("Content-type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{total_size}")
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Last-Modified", self.date_time_string(fs.st_mtime))
        self.end_headers()

        f.seek(start)
        return RangeFileWrapper(f, length)


class RangeFileWrapper:
    def __init__(self, f, length):
        self.f = f
        self.remaining = length

    def read(self, size=-1):
        if self.remaining <= 0:
            return b""
        if size < 0 or size > self.remaining:
            size = self.remaining
        data = self.f.read(size)
        self.remaining -= len(data)
        return data

    def close(self):
        self.f.close()


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    port = 8080
    with ThreadingHTTPServer(("", port), RangeHTTPRequestHandler) as httpd:
        print(f"Serving HTTP on 0.0.0.0 port {port} (with HTTP 206 Byte-Range + YT Session API)...")
        httpd.serve_forever()
