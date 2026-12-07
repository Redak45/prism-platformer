# PRISM — Néon Platformer

Un jeu de plateforme 2D au style néon, jouable directement dans le navigateur.
Tu incarnes un petit cube lumineux qui court, saute, rebondit sur les murs et collecte des cristaux pour atteindre le portail de sortie.

Aucun framework, aucune installation : HTML, CSS et JavaScript pur (Canvas 2D + Web Audio).

## Lancer le jeu en local

**Option 1 — le plus simple :** double-clique sur `index.html`.

**Option 2 — avec un petit serveur local (recommandé) :**

```bash
cd prism-platformer
python3 -m http.server 8080
```

Puis ouvre <http://localhost:8080> dans ton navigateur.

(Alternative avec Node.js : `npx serve .`)

## Commandes

| Action | Clavier | Manette |
| --- | --- | --- |
| Se déplacer | ← → ou Q D (AZERTY) / A D (QWERTY) | Stick gauche / croix |
| Sauter / double saut | Espace, ↑, Z (AZERTY) / W (QWERTY) | A / B |
| Saut mural | Sauter en touchant un mur dans les airs | |
| Traverser une plateforme fine | ↓ ou S | Bas |
| Recommencer le niveau | R | |
| Pause | Échap ou P | Start |
| Sons / musique | M / N | |

Sur téléphone et tablette, des boutons tactiles apparaissent automatiquement.

## Fonctionnalités

- 4 niveaux avec chacun leur ambiance de couleurs
- Physique soignée : accélération, double saut, saut mural, *coyote time*, mémorisation du saut, saut à hauteur variable
- Plateformes mobiles, plateformes traversables, trampolines, pics, points de contrôle
- 3 étoiles par niveau (finir, tous les cristaux, sous le temps de référence)
- Records et progression sauvegardés dans le navigateur
- Effets visuels : particules, déformation du personnage, tremblement de caméra, décor en parallaxe
- Sons et musique générés en temps réel (aucun fichier audio)
- Clavier, manette et écran tactile

## Structure

```
index.html       la page et les menus
css/style.css    le design de l'interface
js/levels.js     les niveaux (cartes en caractères, faciles à modifier)
js/audio.js      sons et musique synthétisés
js/game.js       le moteur : physique, collisions, rendu, interface
```

## Créer ou modifier un niveau

Ouvre `js/levels.js`. Chaque niveau est une grille où 1 caractère = 1 bloc :

```
.  vide              #  bloc solide          =  plateforme traversable
^  pics (sol)        v  pics (plafond)       o  cristal
P  départ            C  point de contrôle    G  portail de sortie
B  trampoline
```

Modifie la grille, enregistre, recharge la page : c'est tout.
