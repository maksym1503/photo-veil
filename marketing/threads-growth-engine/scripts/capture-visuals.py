"""Capture real UI in a disposable project clone; never edits the shipping iOS tree."""
from pathlib import Path
import subprocess, shutil, os, json, time, signal
ROOT=Path(__file__).resolve().parents[3];HERE=ROOT/'marketing/threads-growth-engine';WORK=HERE/'.wrangler/visual-simulator';OUT=HERE/'content/visuals/captures'
SIM=os.environ.get('VEIL_VISUAL_SIMULATOR','5313DE91-2537-44A7-8527-CFCF73722DC5')
def run(args,**kw): return subprocess.run(args,check=True,**kw)
stamp=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()+':'+__import__('hashlib').sha256((HERE/'scripts/capture-visuals.swift').read_bytes()).hexdigest()
if not (WORK/'source-revision.txt').exists() or (WORK/'source-revision.txt').read_text()!=stamp:
 if WORK.exists():shutil.rmtree(WORK)
 WORK.mkdir(parents=True,exist_ok=True)
 archive=subprocess.Popen(['git','archive','HEAD'],cwd=ROOT,stdout=subprocess.PIPE)
 run(['tar','-x','-C',str(WORK)],stdin=archive.stdout);archive.wait()
 (WORK/'source-revision.txt').write_text(stamp)
 harness=WORK/'Tests/PhotoVeilUITests/PhotoVeilUITests.swift'
 harness.write_text(harness.read_text()+'\n'+(HERE/'scripts/capture-visuals.swift').read_text())
 source=ROOT/'Documentation/Marketing/AppStore/Production/ClubRun/revisions/2026-11-26-reference-reconstruction/source'
 for fixture,photo in [('release-owned-sample','driver'),('two-people-car','rear'),('marketing-coast','clubhouse')]:shutil.copy2(source/(photo+'.jpg'),WORK/'Tests/PhotoVeilUITests/Fixtures'/(fixture+'.jpg'))
OUT.mkdir(parents=True,exist_ok=True)
run(['xcrun','simctl','ui',SIM,'appearance','dark'])
run(['xcrun','simctl','status_bar',SIM,'override','--time','9:41','--dataNetwork','wifi','--wifiMode','active','--wifiBars','3','--batteryState','charged','--batteryLevel','100'])
started=time.time()
record=subprocess.Popen(['xcrun','simctl','io',SIM,'recordVideo','--codec=h264','--force',str(WORK/'capture.mov')],stdout=subprocess.DEVNULL,stderr=open(WORK/'record.log','w'))
args=['xcodebuild','test','-project',str(WORK/'PhotoVeil.xcodeproj'),'-scheme','PhotoVeil','-testPlan','VeilIntegration','-destination','id='+SIM,'-derivedDataPath',str(WORK/'build'),'-parallel-testing-enabled','NO','-only-testing:PhotoVeilUITests/PhotoVeilUITests/testVisualBatch','CODE_SIGN_IDENTITY=-','DEVELOPMENT_TEAM=']
with open(WORK/'capture.log','w') as log:
 result=subprocess.run(args,cwd=WORK,stdout=log,stderr=subprocess.STDOUT)
record.send_signal(signal.SIGINT);record.wait(timeout=30)
(WORK/'timing.json').write_text(json.dumps({'record_started':started,'result':result.returncode,'simulator':SIM}))
# Only this isolated test runner's Documents can supply marketing captures.
containers=Path.home()/'Library/Developer/CoreSimulator/Devices'/SIM/'data/Containers/Data/Application'
for directory in containers.glob('*/Documents'):
 for shot in directory.glob('*.png'):
  if shot.stat().st_mtime>=started and shot.stem.split('-')[0] in ['driver','cafe','plate','coast','document','night']:shutil.copy2(shot,OUT/shot.name)
print(json.dumps({'captures':len(list(OUT.glob('*.png'))),'log':str(WORK/'capture.log'),'status':result.returncode}))
raise SystemExit(result.returncode)
