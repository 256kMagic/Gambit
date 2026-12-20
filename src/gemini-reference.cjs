'use strict';

const {setTimeout: wait}=require('node:timers/promises');
class ReferenceDialogTimeout extends Error {
  constructor() {
    super('Gemini’s “Creating content from images and files” dialog stayed open for two minutes. The video prompt was not submitted.');
    this.name='ReferenceDialogTimeout';
  }
}
const attachmentSelector=[
  'file-preview','attachment-preview','.attachment-chip','[data-test-id="file-preview"]',
  '[data-test-id="attachment-preview"]','.file-preview','.attachment-preview',
  'uploader-file-preview','upload-file-preview','uploaded-file','image-attachment',
  '[data-test-id="uploaded-file"]','[data-test-id="image-attachment"]',
  '[aria-label^="Remove file" i]','[aria-label^="Remove attachment" i]','[aria-label^="Remove image" i]'
].join(',');

// The host has already checked the exact turn and hash. These fixed actions
// operate only in the isolated world of the fresh, user-requested video tab.
// A synthetic paste supplies one file without reading/writing the OS clipboard.
function referenceStep({token,stage,selector,mime,data,expires}) {
  if(window!==window.top || location.origin!=='https://gemini.google.com' || location.hash ||
     !/^\/(?:u\/\d+\/)?(?:videos?|app)\/?$/.test(location.pathname)||Date.now()>expires)return 'wrong';
  const s=globalThis.__gambitMedia;
  if(!s||s.token!==token||s.stage!=='filled'||!s.referenceRequested||s.reference)return 'wrong';
  const {root,editor}=s;
  if(!root.isConnected||!editor.isConnected||!root.contains(editor)||
      (editor.tagName==='TEXTAREA'?editor.value:editor.innerText)!==s.prompt||
      editor.querySelector('img,video,audio,[contenteditable="false"]'))return 'changed';
  function visible(el) {
    const r=el.getBoundingClientRect();
    return r.width>0 && r.height>0 && !el.closest('[inert],[hidden],[aria-hidden="true"]') &&
      el.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false;
  }
  if(location.pathname!==s.composerPage)return 'changed';
  if(document.querySelector('user-query,model-response,[data-test-id="user-query"],[data-test-id="model-response"]')||
    [...document.querySelectorAll('input[type=password],input[type=email],iframe[src*="recaptcha"],iframe[src*="challenge"],[data-test-id="quota-exceeded"]')].some(visible))return 'attention';
  const attachments=[...root.querySelectorAll(selector)].filter(el=>!el.parentElement?.closest(selector));
  if(attachments.length>1)return 'ambiguous';
  const preview=attachments[0];
  if(s.dialogPreview && s.dialogPreview!==preview)return 'changed';
  const dialogs=[...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')].filter(visible);
  if(dialogs.length){
    // Only the post-paste notice can suspend verification. Never read the
    // dialog body or interact with its buttons. Background controls can be
    // inert until the user personally dismisses it.
    if(stage!=='check'||!s.pasted||dialogs.length!==1)return 'attention';
    const dialog=dialogs[0];
    const exact=text=>(text||'').trim().replace(/\s+/g,' ').toLowerCase()==='creating content from images and files';
    const name=dialog.getAttribute('aria-label');
    const ids=dialog.getAttribute('aria-labelledby')?.trim();
    if(name){
      if(!exact(name))return 'attention';
    }else if(ids){
      const labels=ids.split(/\s+/).map(id=>document.getElementById(id));
      if(!labels.every(el=>el&&dialog.contains(el))||!exact(labels.map(el=>el.textContent).join(' ')))return 'attention';
    }else{
      const title=dialog.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"],[mat-dialog-title],.mat-mdc-dialog-title');
      if(!title||!visible(title)||!exact(title.textContent))return 'attention';
    }
    if(s.lastPreview && s.lastPreview!==preview)return 'changed';
    s.dialogPending=true;
    s.dialogPreview=preview;
    s.candidate=undefined;
    return 'review';
  }
  if(s.dialogPending && preview)s.dialogPreview=preview;
  if(preview)s.lastPreview=preview;
  if(s.videoModeLabel && ![...root.querySelectorAll('button,[role="button"]')].some(el=>
    visible(el)&&(el.getAttribute('aria-label')||'').trim().toLowerCase()===s.videoModeLabel))return 'changed';
  if(![...document.querySelectorAll('[aria-label^="Google Account" i],a[href^="https://accounts.google.com/SignOutOptions"],[data-test-id="account-menu"],[data-testid="account-menu"]')].some(visible))return 'attention';
  if(stage==='paste') {
    if(attachments.length||s.pasted||!visible(editor))return 'changed';
    const bytes=Uint8Array.fromBase64(data);
    const transfer=new DataTransfer();
    transfer.items.add(new File([bytes],mime==='image/jpeg'?'reference.jpg':mime==='image/png'?'reference.png':'reference.webp',{type:mime}));
    editor.focus();
    if(document.activeElement!==editor)return 'changed';
    s.pasted=true;
    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true,composed:true}));
    return 'pasted';
  }
  if(!s.pasted)return 'ambiguous';
  if(!preview)return 'waiting';
  if([...root.querySelectorAll('progress,[role="progressbar"],mat-progress-spinner,[aria-busy=true]')].some(visible))
    return 'uploading';
  if([...root.querySelectorAll('[role="alert"],[data-test-id="upload-error"]')].some(visible))return 'error';
  const image=preview.querySelector('img');
  if(image&&(!image.complete||!image.naturalWidth))return 'uploading';
  if(!visible(preview) && !(image&&visible(image)) && ![...preview.querySelectorAll('button')].some(visible))return 'waiting';
  if(preview!==s.candidate){s.candidate=preview;return 'uploading';}
  s.reference=preview;
  return 'ready';
}

async function attachReference(web,{signal,reference,token,world,status}){
  const {bytes,mime}=reference;
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>20*1024*1024||
      !['image/png','image/webp','image/jpeg'].includes(mime))throw Error('Choose an image up to 20 MiB.');
  const inspect=async stage=>{
    signal?.throwIfAborted();
    const here=new URL(web.getURL());
    if(here.origin!=='https://gemini.google.com'||here.username||here.password||here.hash||
      !/^\/(?:u\/\d+\/)?(?:videos?|app)\/?$/.test(here.pathname))return 'wrong';
    const args={token,stage,selector:attachmentSelector,expires:Date.now()+5000,
      ...(stage==='paste'&&{mime,data:bytes.toString('base64')})};
    const code='('+referenceStep.toString()+')('+JSON.stringify(args)+')';
    const state=await web.executeJavaScriptInIsolatedWorld(world,[{code}],false);
    signal?.throwIfAborted();
    return state;
  };
  if(await inspect('paste')!=='pasted')throw Error('The Gemini video composer changed before the image was attached.');
  let reviewUntil,reviewing=false,reviewChecks=0,uploadChecks=0;
  while(uploadChecks<120){
    await wait(500,undefined,{signal});
    const state=await inspect('check');
    if(state==='review'){
      reviewUntil??=Date.now()+120000;
      if(Date.now()>=reviewUntil||++reviewChecks>240)throw new ReferenceDialogTimeout();
      if(!reviewing)status?.('Review Gemini’s “Creating content from images and files” dialog in this tab. Nyquest Maxwell will wait up to two minutes.');
      reviewing=true;
      continue;
    }
    if(reviewing){
      reviewing=false;
      status?.('Checking the attached image in Gemini…');
    }
    if(state==='ready')return;
    if(state!=='waiting'&&state!=='uploading')break;
    uploadChecks++;
  }
  throw Error('Nyquest Maxwell could not verify the image attachment. The video prompt was not submitted.');
}
module.exports={attachmentSelector,attachReference,ReferenceDialogTimeout};
