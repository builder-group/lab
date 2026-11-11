use wireframed_core::fuse_ladders::ladder_for_family;
use wireframed_core::spec::FuseFamily;
use wireframed_core::tables::fuse_ladders::STANDARD;

/// The ladder names the tables and the family enum agree on, so `family.name()` always finds its own ladder.
#[test]
fn every_family_has_a_ladder() {
	for family in [FuseFamily::Blade, FuseFamily::Mc4, FuseFamily::Midi, FuseFamily::Mega, FuseFamily::Anl, FuseFamily::ClassT, FuseFamily::Mrbf, FuseFamily::Maxi, FuseFamily::PvMcb, FuseFamily::DcMcb, FuseFamily::DcBreakerInline, FuseFamily::ClbBreaker, FuseFamily::ClassCc, FuseFamily::AcMcb, FuseFamily::ASeriesBreaker, FuseFamily::Mnepv, FuseFamily::Mnepv600] {
		assert_ne!(ladder_for_family(family.name(), None).as_ptr(), STANDARD.as_ptr(), "{}", family.name());
	}
}
