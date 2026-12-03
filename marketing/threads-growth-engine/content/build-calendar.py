"""Reproducible, handwritten editorial seed. No provider calls; no remote writes."""
import json, hashlib, re
from pathlib import Path
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]
LINK='https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720'
# Each blank-line separated paragraph is one original post, never a variation prompt.
DAYS=[
'''A group photo has two audiences: the people who were there, and everyone who might see the post. Before sharing it, ask who is comfortable being in the second group.

Marketplace photo check: the item, the shipping label behind it, the reflection in the window. The thing you are selling is not always the only thing your camera captured.

My camera roll has two settings: beautiful memory and evidence that I have not cleared the kitchen counter.

“Just crop it” works great until the detail you want to hide is in the middle of the photo. The middle remains aggressively un-croppable.

Say your running club gets a great group photo, but one runner prefers to stay off social media. Ask what they are comfortable sharing. If an edited copy works for them, blur their face and check the whole frame before posting.

Veil's face blur tools are for that very ordinary moment: a photo you like, with someone who would rather stay out of the post. Review the result closely before sharing; automatic detection can miss faces.

What is the detail you always check before posting a group photo: faces, name badges, background screens, or something else?''',
'''A photo of your new keys can also be a photo of your address on the envelope underneath. Give the background its own five-second review.

Posting a concert memory? Check the people beside you, not just the person onstage. A close-up of your evening can become an unexpected close-up of someone else's.

I have never taken a picture of a parcel without accidentally inviting my entire hallway into the composition.

The background of a “quick photo” has the organizational skills of an open browser with 47 tabs.

You are explaining a delivery delay with a screenshot. The timeline is useful; the phone number in the corner is not. Cover that detail, open the exported copy, and send the part that actually answers the question.

Veil lets you cover a detail with a manual rectangle, ellipse, or brush. For text you need to conceal, use a solid cover and inspect the exported image at full size. The goal is a useful photo with fewer unnecessary details.

Do you review a screenshot from the center outward or scan the edges first? I keep finding the important-to-hide stuff in the corners.''',
'''A vehicle listing can show the car clearly without showing every identifying detail around it. Check the plate, parking permit, house number, and reflections before it goes up.

Good photo habits do not need a complicated system. Make a separate copy for sharing, check the visible details, then review the metadata choice too.

The most consistent supporting actor in my photos is a very readable license plate that nobody invited.

Taking 12 photos to find one good angle, then discovering the address is visible in all 12. A highly efficient way to create one more task.

Selling your car? You can like the angle of a listing photo and still want the plate covered. Edit the copy you plan to post, then zoom in to check the plate and any reflections. No need to redo the entire driveway photo shoot.

This is Veil's real Plates workflow in the approved Club Run artwork. Plate detection is a starting point: check the whole image and cover anything it missed before exporting.

When you list something online, do you make a special photo for the listing or reuse a photo you already have?''',
'''A cafe photo can include a stranger's laptop screen. Before posting the latte, zoom in on the tables around it. Your subject is not the camera's only subject.

Sharing a work-in-progress photo? Check sticky notes, whiteboards, tabs, and desk labels. Small text gets a lot less small when someone opens the full image.

My desk photos come with bonus content: a to-do list I have been ignoring since Tuesday.

The photo: one very nice coffee. The background: an unsolicited quarterly planning document.

Picture a handmade gift beside a roll of wrapping paper and a delivery label. Before the photo goes online, cover the address with a solid shape. The gift can have its moment without the label getting one too.

Faces and labels are visible details. Photo location data is a different layer. In Veil, review both: conceal what is in the picture, then choose Remove or Keep metadata before saving or sharing.

What is easier to forget in a photo: something in the background, or information you cannot see in the pixels?''',
'''That birthday picture might include a school logo, a name tag, or the street outside. If children are in the frame, take an extra moment with those details and the adults responsible for them.

A photo can be fine for a family chat and wrong for a public feed. Choose the audience before choosing the version you send.

There is always one group photo where everyone looks great and the background is a complete administrative situation.

“Can you send the original?” is a question that deserves a second look at what is actually in the original.

Your child had a great weekend, and the photo shows it. Other children are in the background. Before posting, ask about permission and decide whether a crop or an edited copy respects the other families' choices.

Veil's manual privacy tools can cover a face, name badge, or other visible detail in the copy you share. Check the entire frame yourself; detection cannot decide who has agreed to appear in your post.

What is your group's rule for sharing event photos: ask first, shared album only, or everyone chooses their own?''',
'''Before sharing a ticket screenshot, check the barcode, booking reference, name, and date. A pretty ticket layout can still carry information someone else could use.

A blurred preview is not the final check. Open the exported image and look at the areas you meant to conceal, including the edges of every cover.

My “quick screenshot” process now includes a tiny scavenger hunt for information I absolutely did not mean to send.

The screenshot crop is a confidence exercise until a notification decides it would also like to be part of the announcement.

That booking screenshot has the fun part of a trip and the reference number in the same frame. Share the destination if you want to; cover the code and barcode first. Editing the picture does not secure the booking itself.

In Veil, a solid cover is a practical option for a readable code or reference number. Make it large enough to cover the full detail, then inspect the saved output. Editing the picture does not cancel or secure the underlying booking.

What is the one screenshot you always double-check before sending: tickets, maps, receipts, or a chat?''',
'''If a photo includes a document, check more than the headline. Signatures, account numbers, QR codes, and margin notes can all be readable in the full-size copy.

The photo you post does not need every detail your camera saved. Decide what serves the story, and review the rest before it leaves your phone.

A receipt photo is a surprisingly effective way to announce both what you bought and exactly where you were at 8:43.

I used to think the tiny text in a photo was tiny. Then I discovered the extremely popular feature called zoom.

A freelance milestone is worth celebrating. If you use an invoice screenshot to tell the story, inspect the header and footer as well as the obvious name field. Client details can appear in more than one place.

Veil includes heuristic document detection plus manual tools. Treat detection as a helper, then inspect every field yourself. For information that must be unreadable, use a solid cover and check the exported result.

Have you ever found a detail in the full-size image that you could not see in the preview? What was it?''',
'''A watermark can explain whose work someone is looking at. It does not stop someone from copying it. Keep the claim smaller than the mark.

When sharing a draft, choose watermark wording that tells the recipient what it is: “Draft,” “Sample,” or your name. Avoid putting sensitive information into the watermark itself.

My drafts are clearly labeled “draft” because apparently “final_final_v7” was not clear enough.

The confidence of a file named “final” is unmatched by anything else in the creative process.

Sending an illustration preview? A visible Sample watermark can explain what the recipient is looking at. It does not prevent copying, but it can make the purpose clear without a long email explaining the purpose.

Veil lets you add a custom text watermark and adjust its placement, size, opacity, and rotation. It becomes part of the exported pixels. A watermark can label your image; it does not establish ownership, keep the image confidential, or prevent copying.

When someone sends you a preview, what label is most useful: Draft, Sample, For review, or something more specific?''',
'''Before posting a home project, check windows, door numbers, mail, and reflections. A room photo can show more of the neighborhood than you planned.

A location choice is worth reviewing even when a photo has no visible address. What is inside the image and what is attached to the file are separate checks.

The mirror in the background has never once respected my intention to photograph only the new bookshelf.

Home improvement photos: 10% shelves, 90% discovering what can be seen through a window.

A room makeover photo can reveal a readable street sign through the window. Before posting, check the view as well as the room. A small edit to the shared copy may be all you need; removing metadata will not hide that sign.

Veil offers a Remove or Keep metadata choice before export. Removing supported embedded metadata is useful, but a street sign inside the image still needs its own edit. Receivers and photo services may also add their own dates or identifiers.

What is your most overlooked photo background: windows, mirrors, mail, or the screen across the room?''',
'''A race bib, team shirt, and location tag can tell a bigger story together than each detail does alone. Review the combination, not just one item at a time.

When someone asks to be left out of a public post, save a separate edited copy. You can respect the request without altering the original memory.

Every running club photo contains one person checking their watch and one person who somehow looks ready for a magazine cover. I am usually neither.

The post-run photo is the only part of the workout where everyone suddenly needs another minute to get ready.

Suppose the group finally gets a photo everyone likes, and one runner asks to stay out of public posts. Respect the request first. If they agree to an edited version, check the whole image after covering their face.

The Club Run artwork shows Veil's actual face-editing interface. Start with detection, inspect the result, and use manual tools where needed. A face edit is one part of reviewing a photo, not a promise of anonymity.

Do you have a designated person who checks the group photo before it goes online, or does everybody give it a quick look?''',
'''Before sharing a donation receipt or a good-news email, check the sender line and reference fields. The story is the milestone; the surrounding account details can stay private.

A useful sharing habit: decide who needs the full image and who just needs the relevant part. Different audiences can get different copies.

The screenshot I need is always directly beside the screenshot with absolutely everything I should not send. The camera roll enjoys suspense.

For a small business packing an order, the finished box makes a nice photo. The customer's address label deserves a separate check. Cover it before sharing the packaging, even when the box itself is the story.

At a community event, an easy photo rule could be: ask before posting a close-up. Editing tools can help with a shared copy afterward. A short conversation can help before you reach for the camera.

Your first sale deserves a little celebration. If you share a confirmation screenshot, keep the customer's name and contact details out of it. Crop or cover what is unrelated, then inspect the final copy at full size.

What is a small sharing habit you picked up from a friend that you now use without thinking?''',
'''A meeting whiteboard can carry more than today's agenda. Check the faded writing, corner notes, and names at the bottom before sharing a photo of the room.

If you reuse an old photo, review it again for the new audience. The image stayed the same; where it is going may have changed.

I have spent longer hiding a name on a whiteboard than I spent writing the original meeting note. A humbling productivity metric.

Ready to ask a public forum for feedback on a prototype? Check the sticky notes around it first. A project code on the desk can end up just as readable as the object you actually want people to discuss.

A helpful bug report needs the panel showing the problem. It rarely needs the customer details in the panel beside it. Cover unrelated information in the screenshot and make sure the exported copy still explains the issue.

Before sharing an event setup photo, take a look at the signup sheet on the table. Small text can be easy to miss in a thumbnail. Review the full-size copy so the update does not also become a list of contact details.

When you ask someone to review a photo before posting, what do you ask them to look for first?''',
'''Before sharing a map screenshot, look for your starting point, saved places, and the account icon. The destination may be public while the rest is more personal.

A disappearing message is still a shared image. Make the same careful copy you would be comfortable sending without a timer.

My route screenshot has three landmarks: where I went, where I got lost, and the home pin I almost forgot was there.

Want to share a favorite hiking trail without showing your regular parking spot? Check the map screenshot, visible landmarks, and location metadata separately. Each can reveal something the other checks will miss.

Restaurant directions should get someone to dinner. A screenshot does not need to include your saved Home marker to do that. Crop or cover what is unrelated, then check that the route still makes sense.

A behind-the-scenes photo can show your creative process and a client name on a folder. Before posting, check labels as well as faces. You can show the work without putting every detail of the workspace on display.

Do you turn off location tagging before taking photos, review location before sharing, or use a mix depending on the situation?''',
'''Before a holiday card photo becomes a public post, check the house number and envelope pile. A nice portrait and an address list can accidentally share a frame.

A saved edit deserves a last look, especially if you changed the crop or rotation. Check the details you meant to conceal in the final orientation.

Good privacy habits can be pleasantly boring: look closely, share the useful version, repeat. No dramatic soundtrack required.

My most reliable photo-editing technique is noticing the thing I missed immediately after I think I am finished.

Some photos need a beautiful color grade. Some need a rectangle over a shipping label. Art has range.

Making a year-end collage? Check each tile at full size before reviewing the whole grid. A readable name badge can disappear in the small preview and reappear when someone opens the posted image.

Two weeks of small photo-sharing checks: what is one habit you would actually keep? Not the perfect routine, just the one you would use on a busy day.'''
]
assert len(DAYS)==14
CATEGORIES=['everyday','everyday','humor','humor','story','product','question']
LATE=['everyday','everyday','humor','story','story','story','question']
HOURS=[600,710,820,930,1040,1150,1260]
from random import Random
TOPICS=['Group photos','Screenshots and labels','Vehicle listings','Workspaces','Family and consent','Tickets and codes','Documents','Watermarks','Home and location','Running clubs','Small businesses','Work in progress','Maps and routes','The final review']
VISUALS={(0,4):'club-run-face.png',(2,5):'club-run-plate.png',(3,5):'two-layer-check.png',(5,1):'export-check.png',(7,0):'watermark-boundary.png',(8,1):'location-check.png'}
def topic_for(text,fallback):
    groups=[('Watermarks',r'watermark|Sample mark'),('Travel codes',r'barcode|booking|reference number|ticket'),('Plates and vehicle listings',r'plate|selling your car|paintwork'),('Metadata and location',r'metadata|street sign|location|map screenshot|trail|Home marker'),('Labels and addresses',r'label|shipping|delivery|address'),('Family and consent',r'children|child|famil|permission|consent'),('Group photo consent',r'group photo|running club|runner|group picture'),('Screenshots',r'screenshot|invoice|bug report'),('Workspaces',r'workspace|client|prototype|signup|sticky note')]
    return next((name for name,pattern in groups if re.search(pattern,text,re.I)),fallback)
posts=[]
for day,block in enumerate(DAYS):
    texts=block.split('\n\n');assert len(texts)==7,(day,len(texts))
    cats=CATEGORIES if day<10 else (LATE if day<13 else ['everyday','everyday','everyday','humor','humor','story','question'])
    for i,text in enumerate(texts):
        link=(i in ([4,5] if day<10 else [0,4]))
        if link:text+='\n\n'+LINK
        minute=HOURS[i]+Random(202612020+day*7+i).randint(-14,14)
        dt=datetime(2026,12,2+day,minute//60,minute%60,tzinfo=ZoneInfo('America/New_York'))
        key=VISUALS.get((day,i)); media=[]
        if key:
            path=ROOT/'public/media'/key; im=Image.open(path)
            alt={'club-run-face.png':'Approved Club Run artwork showing the real Veil face editing screen. Staged synthetic campaign photography.','club-run-plate.png':'Approved Club Run artwork showing the real Veil plate concealment screen. Staged synthetic campaign photography.','two-layer-check.png':'Educational card: check the visible details and the attached metadata separately.','export-check.png':'Educational card: open the final export, zoom in, and review all covered details.','watermark-boundary.png':'Educational card explaining that watermarks label an image and do not prevent copying.','location-check.png':'Educational card: location can appear in the picture and in the file metadata.'}[key]
            media=[dict(key=key,alt=alt,width=im.width,height=im.height,bytes=path.stat().st_size,mime='image/png',sha256=hashlib.sha256(path.read_bytes()).hexdigest(),approved=True)]
        posts.append(dict(id=f'veil-202612{2+day:02d}-{i+1:02d}',text=text,category=cats[i],topic=topic_for(text,TOPICS[day]),hook=text.split('.')[0][:100],hook_type={'question':'question','story':'scenario','humor':'humor','product':'demonstration','everyday':'checklist'}[cats[i]],style={'everyday':'practical observation','humor':'relatable light humor','story':'illustrative scenario','product':'truthful product demonstration','question':'community question'}[cats[i]],scheduled_at=dt.astimezone(ZoneInfo('UTC')).isoformat().replace('+00:00','Z'),status='draft',media_json=media,campaign_link=LINK if link else None,model='codex-editorial-seed-v1',approved_hash=None,published_at=None,remote_id=None,permalink=None,content_hash=hashlib.sha256(re.sub(r'\s+',' ',text.lower()).strip().encode()).hexdigest()))
from collections import Counter
assert len(posts)==98 and sum(bool(p['campaign_link']) for p in posts)==28
assert max(len(p['text']) for p in posts)<=500,max(len(p['text']) for p in posts)
assert len({p['content_hash'] for p in posts})==98
(ROOT/'content/calendar.json').write_text(json.dumps(posts,indent=2,ensure_ascii=False)+'\n')
header='''# Veil · two weeks of useful conversations

Editorial review seed · December 2–15, 2026 · America/New_York (EST / UTC−05:00).
Seven posts daily across roughly 10 a.m.–9 p.m. ET with varied minutes; about 7 a.m.–6 p.m. Pacific.
All 98 posts start as drafts. Nothing here authorizes live publishing.

Mix: 29 everyday, 25 humor, 20 illustrative stories, 10 product, 14 questions.
28 App Store links (two per day). No fabricated testimonials, outcome metrics,
endorsements, or security guarantees. Stories are illustrative scenarios, not
reported customer evidence. Subject the batch to editorial scoring before approval.

Visuals: four original code-rendered educational cards and two proportional
resizes of owner-approved genuine Club Run product artwork. See media-provenance.json.

'''
md=header
for p in posts:
    d=datetime.fromisoformat(p['scheduled_at'].replace('Z','+00:00')).astimezone(ZoneInfo('America/New_York'))
    md+=f"## {d:%a, %b %d · %I:%M %p} ET — {p['category']}\n\n{p['text']}\n\n"
    if p['media_json']:md+=f"Artwork: `{p['media_json'][0]['key']}` — {p['media_json'][0]['alt']}\n\n"
(ROOT/'content/calendar.md').write_text(md.rstrip()+'\n')
print(json.dumps(dict(posts=len(posts),categories=Counter(p['category'] for p in posts),links=sum(bool(p['campaign_link']) for p in posts),max_chars=max(len(p['text']) for p in posts),media=sum(bool(p['media_json']) for p in posts)),indent=2))
