# Administration plateforme du brouillon

## Réalisé sur la branche de travail

- [x] Ajouter les rôles plateforme et le journal d’actions.
- [x] Empêcher la reprise automatique d’un administrateur révoqué.
- [x] Sauvegarder et restaurer l’état d’une boutique suspendue, avec retour en revue si l’état est incomplet.
- [x] Construire la garde et la navigation d’administration.
- [x] Construire la vue d’ensemble, la liste des boutiques et le détail boutique.
- [x] Construire les utilisateurs, les rôles et l’administration des abonnements.
- [x] Ajouter les tests unitaires et de routage présents dans le dépôt.
- [x] Vérifier tests, type-check et build de production sur GitHub Actions.

## À traiter par Lovable avant toute mise en service

- [ ] Corriger la réactivation d’une boutique dont le plan sauvegardé est `active` et dont `suspended_trial_ends_at` est légitimement NULL.
- [ ] Restreindre l’exécution de `is_platform_admin(uuid)` aux rôles de confiance ; l’interface utilise `is_gestock_admin()`.
- [ ] Aligner les compteurs `admin_overview()` avec la règle UI pour les plans `active` sans date de fin.
- [ ] Appliquer les migrations dans l’environnement GESTOCK et vérifier les droits/RLS avec deux vrais comptes.
- [ ] Tester suspension, réactivation, attribution/retrait de rôle, isolation boutique et demandes de paiement sur la base réelle.
- [ ] Vérifier les parcours responsive et l’accès administrateur dans le navigateur après application des migrations.

## Réservation de stock (PR #10 / #11)

- [ ] Consolider les PR #10 et #11 : elles se chevauchent et ne doivent pas être fusionnées séparément.
- [ ] Renuméroter la migration de réservation après les migrations déjà présentes dans cette branche (0004 à 0008), puis régénérer le journal et les snapshots Drizzle.
- [ ] Exécuter les tests transactionnels SQL, notamment les confirmations concurrentes, ventes directes, livraison et annulation.

## Livraison

- La branche reste isolée ; aucune modification de `main` ou de la production.
- Ne fusionner ni déployer qu’après validation des migrations, des tests de base de données et des parcours réels, puis accord explicite de l’utilisateur.
