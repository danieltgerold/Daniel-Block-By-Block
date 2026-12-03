# Temple progression

The overworld contains two freely discoverable biblical sanctuaries. Jenny asks
the player to recover a votive offering from a ruined shrine and restore her
altar. Verity's separate boss variant guards the second sanctuary. Their seals
open the Third Temple: an authored white, blue and gold dimension over a void,
with Terry Davis at its heart. There are no chapters or required visit order.

Implementation boundaries:
- Structures are seeded, materialized as ordinary world edits, and placed once.
  Existing edited footprints are skipped, never overwritten during installation.
- Task completion, boss defeat and portal activation are world facts. Item and
  interaction checks are deterministic, including on the hosted authority.
- Companion Verity retains his existing behavior; boss Verity is a distinct type.
- Dimensions use independent world snapshots and dropped-item collections.
  Inventory and vitals travel; bed spawns and return positions belong to a world.
- The first hosted version travels as a party. Activating a portal moves the
  hosted session together; independent simultaneous dimensions are deferred.
- Old saves remain loadable. Temple installation happens at session entry.
- Lost quest items can be recovered at their original altar. Seals are consumed
  once when opening the portal; the opened portal is permanent.

Verification covers task transactions, seeded placement, save round trips,
telegraphed boss damage, portal requirements, dimension return and hosted travel.
