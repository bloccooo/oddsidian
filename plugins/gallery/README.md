# Odd Gallery (`odd-gallery`)

Browse pictures without opening them one by one.

- **Click a folder** that's mostly pictures (at least 3, and most of its files) in the file
  list: it shows as a gallery in the current tab. Back (←) returns to where you were. Turn this
  off in _Settings → Odd Gallery_. The _Open this folder as a gallery_ command shows the open file's folder, whatever it holds.
- Click a picture to see it big. **← →** browse, click the picture to zoom to 100%, **Esc**
  closes.
- The slider changes the thumbnail size (remembered on your computer); **Include subfolders**
  shows pictures from subfolders too (an empty folder says how many are in its subfolders).
- Big folders show 300 pictures at first, then **Show N more pictures**. New or removed
  pictures (a sync, a drop) redraw the grid after a quiet second, keeping your place.
- A picture that can't load (not downloaded yet, damaged) shows its name and "Can't show this
  picture", in the grid and in the big view.
- Renaming or moving the folder keeps the gallery on it; a deleted folder says so.

## In a note

````
```gallery
Art/Concepts
Art/Logo.png
size: 160
subfolders: yes
```
````

One folder or picture per line (plain paths, paths relative to the note, or `[[links]]`).
`size:` and `subfolders:` are optional. The grid updates when pictures are added or removed.
