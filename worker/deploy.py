import json, os, subprocess, uuid
A="5a3b548bceecb5ec16940c7e3b20c145"
tok=open('/tmp/cf/token').read().strip()
meta={
 "main_module":"index.js",
 "compatibility_date":"2025-11-01",
 "compatibility_flags":[],
 "bindings":[
  {"type":"plain_text","name":"ALLOWED_ORIGINS","text":"https://rawash-foul.github.io,https://www.rawash-foul.github.io"},
  {"type":"plain_text","name":"CARD_PAYMENTS","text":"off"},
  {"type":"plain_text","name":"MAX_AMOUNT","text":"3000"},
  {"type":"plain_text","name":"MIN_AMOUNT","text":"5"},
  {"type":"plain_text","name":"ORDER_WEBHOOK","text":""},
  {"type":"plain_text","name":"PAY_DELIVERY_ONLINE","text":"1"},
  {"type":"plain_text","name":"AUTO_DISCOUNT_PCT","text":"10"},
  {"type":"plain_text","name":"PAYMENT_OPTIONS","text":""},
  {"type":"plain_text","name":"SITE_URL","text":"https://rawash-foul.github.io"},
  {"type":"plain_text","name":"TELEGRAM_CHAT_ID","text":""},
  {"type":"d1","name":"DB","id":"a091fe54-6b7e-43d9-88a9-71ca343cddd4"},
  {"type":"inherit","name":"KITCHEN_PIN"},
  {"type":"inherit","name":"ORDER_SHEET_URL"},
  {"type":"inherit","name":"EASYKASH_API_KEY"},
  {"type":"inherit","name":"EASYKASH_HMAC_SECRET"}
 ]
}
b=uuid.uuid4().hex
parts=[]
def add(name, filename, ctype, data):
    parts.append(("--"+b+"\r\n").encode())
    parts.append(('Content-Disposition: form-data; name="%s"; filename="%s"\r\n'%(name,filename)).encode())
    parts.append(("Content-Type: %s\r\n\r\n"%ctype).encode())
    parts.append(data if isinstance(data,bytes) else data.encode())
    parts.append(b"\r\n")
add("metadata","metadata.json","application/json",json.dumps(meta))
for f in ["index.js","menu-table.js","areas-table.js"]:
    add(f,f,"application/javascript+module",open("/tmp/cf/src/"+f,'rb').read())
parts.append(("--"+b+"--\r\n").encode())
body=b"".join(parts)
open('/tmp/cf/upload.bin','wb').write(body)
open('/tmp/cf/boundary.txt','w').write(b)
r=subprocess.run(["curl","-s","-X","PUT",
  "https://api.cloudflare.com/client/v4/accounts/%s/workers/scripts/rawash-pay"%A,
  "-H","Authorization: Bearer "+tok,
  "-H","Content-Type: multipart/form-data; boundary="+b,
  "--data-binary","@/tmp/cf/upload.bin"],capture_output=True,text=True)
print(r.stdout[:800])
print("STDERR",r.stderr[:200])
