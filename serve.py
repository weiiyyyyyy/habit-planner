# 本機測試用伺服器：python serve.py，再打開 http://localhost:8080
# 有些 Windows 會把 .js 登記成純文字，瀏覽器就不肯執行，所以在這裡直接指定類型。
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import functools

SimpleHTTPRequestHandler.extensions_map.update({
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.webmanifest': 'application/manifest+json',
})


class Handler(SimpleHTTPRequestHandler):
    # 測試時不用快取，每次都送最新的檔案
    def send_head(self):
        del self.headers['If-Modified-Since']
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    handler = functools.partial(Handler, directory=str(Path(__file__).parent))
    print('打開 http://localhost:8080 （按 Ctrl+C 停止）', flush=True)
    try:
        ThreadingHTTPServer(('127.0.0.1', 8080), handler).serve_forever()
    except KeyboardInterrupt:
        pass
