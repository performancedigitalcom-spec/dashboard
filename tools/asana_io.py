"""Read or write the encrypted Asana extract (data/asana.enc) that feeds the budgets, tactic filter and targeting cards.

  PD_DATA_KEY=... python tools/asana_io.py get  out.json     # decrypt the current extract
  PD_DATA_KEY=... python tools/asana_io.py put  asana.json   # encrypt a new extract into data/asana.enc

asana.json shape: {"updated": "YYYY-MM-DD", "source": "...", "clients": [
  {"client": <dashboard client name>, "on_dash": bool, "note": str|null,
   "targeting": {"goals", "geo", "audience", "interests"},
   "orders": [{"name", "url", "status", "start", "end", "note",
               "lines": [{"t": tactic | [tactics], "amt": monthly $, "frm": "YYYY-MM", "to": "YYYY-MM"}]}]}]}
Tactic keys: Meta, TikTok, CTV, Display, Native, Audio, DOOH, Search (ad spend + mgmt fee), YouTube, App, Email.
"""
import base64, gzip, json, os, secrets, sys

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, '..', 'data', 'asana.enc')


def key():
    return AESGCM(base64.b64decode(os.environ['PD_DATA_KEY'].strip()))


def main():
    cmd, f = sys.argv[1], sys.argv[2]
    if cmd == 'get':
        raw = open(PATH, 'rb').read()
        json.dump(json.loads(gzip.decompress(key().decrypt(raw[:12], raw[12:], None))), open(f, 'w'), indent=1)
    elif cmd == 'put':
        obj = json.load(open(f))
        assert isinstance(obj.get('clients'), list), 'clients list missing'
        for c in obj['clients']:
            for o in c['orders']:
                for l in o['lines']:
                    assert l['frm'] <= l['to'] and l['amt'] >= 0, (c['client'], o['name'], l)
        iv = secrets.token_bytes(12)
        open(PATH, 'wb').write(iv + key().encrypt(iv, gzip.compress(json.dumps(obj, separators=(',', ':')).encode(), 9), None))
        # limited ("no investment") copy for sales logins: budgets and order notes removed
        import importlib.util
        spec = importlib.util.spec_from_file_location('bs', os.path.join(HERE, 'build_site.py'))
        bs = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(bs)
        lk = AESGCM(bs.limited_key(base64.b64decode(os.environ['PD_DATA_KEY'].strip())))
        iv = secrets.token_bytes(12)
        open(os.path.join(os.path.dirname(PATH), 'lim_asana.enc'), 'wb').write(
            iv + lk.encrypt(iv, gzip.compress(json.dumps(bs.strip_money('asana', obj), separators=(',', ':')).encode(), 9), None))
    else:
        sys.exit('get|put')
    print('ok')


if __name__ == '__main__':
    main()
