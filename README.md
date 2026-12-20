# DoggySpout — reproduction d'une boutique Shopify (projet portfolio)

**Démo en ligne : https://hydrowellbico-code.github.io/doggyspout-demo/**

![Page d'accueil](docs/home.jpg)

Reproduction fidèle de la boutique Shopify DoggySpout (fontaines à eau pour chiens), thème Shopify **Impulse 8.2.1**
personnalisé (« Cart Drawer Optimization »), servie par une application **Next.js 16** qui rend le balisage d'origine
section par section et répond elle-même aux API storefront qu'appellent les scripts du thème.

Une **version 100 % allemande** de la même boutique a aussi été réalisée (textes traduits au vouvoiement, prix en
euros, marché DE) ; elle n'est pas publiée ici.

## Ce qui a été fait

- **88 pages reproduites** : accueil, 25 fiches produit (fontaines, packs, filtres, offres « straight to checkout »),
  5 collections, blog + 10 articles, ~35 pages de contenu (advertorials, listicles, landing pages, FAQ, à propos,
  programme d'affiliation), pages légales, panier, recherche.
- **Rendu section par section** : chaque page est découpée en sections Shopify (`shopify-section-*`, groupes
  header / popup / footer) à partir du balisage d'origine ; le découpage suit la profondeur des balises en ignorant
  celles écrites dans les scripts et styles (évite qu'une section en avale une autre).
- **« Mini Shopify » local** (`src/proxy.ts`, `src/app/api`) : panier AJAX (`/cart.js`, `/cart/add|change|update|clear.js`)
  au format exact de Shopify — clés de ligne, totaux, cadeaux gratuits ajoutés avec la fontaine et remisés à 0 $,
  plans d'abonnement —, payloads produit `/products/<handle>.js|.json`, `/variants/<id>.js`, Section Rendering API
  (`?section_id=` / `?sections=`), recherche prédictive et page de résultats rendues avec les cartes produit du thème.
- **Tiroir panier, sélecteur de taille Kaching Bundles, avis Judge.me, TrustBox Trustpilot, popup Alia (« Try your
  luck »)** : les scripts d'origine tournent contre des substituts locaux qui renvoient les réponses capturées ;
  rien n'est envoyé aux applications. Scripts d'analytics et de tracking retirés.
- **Images responsive** : correction des `srcset` locaux (largeur réelle lue dans l'en-tête du fichier) pour garder
  les mêmes largeurs de mise en page qu'avec le CDN Shopify ; variantes de taille CDN servies depuis l'original.
- `scripts/prepare.py` transforme la capture (non publiée) en `src/data/` (sections, catalogue, cartes) et `public/`.

## Version GitHub Pages

GitHub Pages ne sert que des fichiers statiques. `scripts/export-static.mjs` rend chaque page depuis le serveur Next
(`next start`), préfixe toutes les URL par `/doggyspout-demo/` et ne copie que les médias réellement référencés.
Les endpoints du serveur sont repris dans le navigateur par un **service worker** (`static/sw.js`) : panier conservé
localement, Section Rendering API, recherche, substituts des applications. Les vidéos ont été réencodées (H.264, 1280 px de large max) pour alléger la démo.

Démo portfolio : **paiement désactivé** (les boutons de paiement affichent un message), formulaires sans envoi,
pages en `noindex`.

Les médias (`public/`, ~735 Mo d'origine) ne sont pas dans la branche `main` : la version publiée, élaguée aux seuls
fichiers référencés, est dans la branche `gh-pages`.

![Fiche produit](docs/product.jpg)

## Stack

Next.js 16 (App Router, proxy, route handlers) · React 19 · TypeScript · Shopify Liquid / thème Impulse (Online
Store 2.0, balisage d'origine) · Service Worker · Python (préparation des données)

## Lancer en local

```
npm ci
npx next build && npx next start -p 3920
```

---

Reproduction réalisée à des fins de portfolio ; la marque DoggySpout et les contenus appartiennent à leurs
propriétaires. Ce n'est pas le site officiel et aucun achat n'est possible.
