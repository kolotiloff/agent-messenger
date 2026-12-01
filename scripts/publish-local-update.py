#!/usr/bin/env python3
"""Stage one signed update to this user's local development channel.
The private key stays in Keychain. No upload, provider call or client shutdown.
"""
import argparse,base64,hashlib,json,os,pathlib,plistlib,re,shutil,subprocess,tempfile
from release_version import release_info

p=argparse.ArgumentParser()
p.add_argument('bundle_directory',type=pathlib.Path)
p.add_argument('--sparkle',required=True,type=pathlib.Path)
p.add_argument('--notes',required=True,type=pathlib.Path)
p.add_argument('--key-file',type=pathlib.Path,help='sign with this exported private key instead of the Keychain (CI)')
p.add_argument('--directory',type=pathlib.Path,default=pathlib.Path.home()/'Library/Application Support/AgentMessenger/updates')
a=p.parse_args();source=a.bundle_directory.resolve();target=a.directory.resolve()
app=source/'Kotel.app';archive=source/'Agent-Messenger-mac.zip'
with (app/'Contents/Info.plist').open('rb') as f: info=plistlib.load(f)
build=int(info['CFBundleVersion'])
if info.get('AMLocalDesktopPreview'): raise SystemExit('A local desktop copy cannot be a signed update')
if info.get('AMClientAPI')!=1: raise SystemExit('Unsupported client API')
subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',str(app)],check=True)
meta=json.loads(subprocess.check_output([str(app/'Contents/Resources/kotel'),'version']))
version = meta['version']
display, package_build = release_info(version, meta.get("build", build))
if (info['CFBundleShortVersionString'], build) != (display, package_build):
    raise SystemExit('Bundle version does not match the embedded client')
if meta['revision']=='0'*40 or meta['os']!='darwin' or not re.fullmatch('[0-9a-f]{40}',meta['revision']): raise SystemExit('Bundle metadata mismatch')
if a.key_file is None:
 public=subprocess.check_output([str(a.sparkle/'bin/generate_keys'),'--account','agent-messenger-preview','-p'],text=True).strip()
 if public!=info['SUPublicEDKey']: raise SystemExit('Signing key does not match application')
def verify(path,sig):
 # With a key file the public key cannot be read back from the Keychain, so
 # every signature is checked against the app's own key before it is kept.
 if a.key_file is not None:
  subprocess.run(['go','run','./scripts/verify-update-signature',info['SUPublicEDKey'],str(path),sig],check=True)
notes=a.notes.read_text();raw=archive.read_bytes()
if len(raw)>256*1024*1024 or not raw or len(notes.encode())>16000: raise SystemExit('Update exceeds limits')
digest=hashlib.sha256(raw).hexdigest()
# Verify that the exact ZIP being signed contains the supplied application.
with tempfile.TemporaryDirectory(prefix='am-publish-') as d:
 subprocess.run(['/usr/bin/ditto','-x','-k',str(archive),d],check=True)
 unpacked=pathlib.Path(d)/'Kotel.app'
 subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',str(unpacked)],check=True)
 def files(root):return {str(x.relative_to(root)):('link',os.readlink(x)) if x.is_symlink() else ('file',x.stat().st_mode&0o777,hashlib.sha256(x.read_bytes()).hexdigest()) for x in root.rglob('*') if x.is_file() or x.is_symlink()}
 if files(app)!=files(unpacked):raise SystemExit('ZIP and bundle differ; refusing to sign')
if a.key_file is not None:
 signer=[str(a.sparkle/'bin/sign_update'),'--ed-key-file',str(a.key_file),'-p']
else:
 signer=[str(a.sparkle/'bin/sign_update'),'--account','agent-messenger-preview','-p']
signature=subprocess.check_output(signer+[str(archive)],text=True).strip()
verify(archive,signature)
manifest=dict(schema=1,build=build,version=version,revision=meta['revision'],os=meta['os'],arch=meta['arch'],client_api=1,sha256=digest,length=len(raw),signature=signature,notes=notes)
target.mkdir(parents=True,exist_ok=True,mode=0o700)
previous=target/'manifest.json'
if previous.exists():
 old=json.loads(previous.read_text())
 snapshot=target/'current.json'
 if snapshot.exists():old=json.loads(base64.b64decode(json.loads(snapshot.read_text())['manifest']))
 if int(old['build'])>build or (int(old['build'])==build and old['sha256']!=digest):raise SystemExit('Refusing an older or conflicting build')
with tempfile.TemporaryDirectory(prefix='.publish-',dir=target) as d:
 temp=pathlib.Path(d);m=temp/'manifest.json'
 m.write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':'))+'\n')
 signed=subprocess.check_output(signer+[str(m)],text=True).strip()
 verify(m,signed)
 if len(base64.b64decode(signed,validate=True))!=64:raise SystemExit('Unexpected signature')
 dest=target/(digest+'.zip')
 if dest.exists():
  if dest.is_symlink() or hashlib.sha256(dest.read_bytes()).hexdigest()!=digest:raise SystemExit('Archive collision')
 else:
  copy=temp/'archive.zip';shutil.copyfile(archive,copy);os.chmod(copy,0o600);os.link(copy,dest)
 s=temp/'manifest.sig';s.write_text(signed+'\n')
 os.chmod(m,0o600);os.chmod(s,0o600)
 # A check between these replacements fails signature validation safely.
 os.replace(s,target/'manifest.sig');os.replace(m,target/'manifest.json')
 # A single envelope switches the complete metadata after both files exist.
 envelope=temp/'current.json'
 envelope.write_text(json.dumps({'manifest':base64.b64encode((target/'manifest.json').read_bytes()).decode(),'signature':base64.b64encode((signed+'\n').encode()).decode()}))
 os.chmod(envelope,0o600);os.replace(envelope,target/'current.json')
 # Ready-to-upload public assets contain only signed metadata and the app.
 export=source/'release-assets';export.mkdir(exist_ok=True)
 name='update-'+meta['os']+'-'+meta['arch']+'.json'
 shutil.copyfile(target/'manifest.json',export/name);shutil.copyfile(target/'manifest.sig',export/(name+'.sig'))
 shutil.copyfile(dest,export/(digest+'.zip'))
print(json.dumps(dict(version=version,build=build,channel=str(target),signed=True)))
