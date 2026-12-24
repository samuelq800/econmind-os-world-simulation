-- REVIEW-ONLY, not a migration or an activation workflow.
-- This new bounded derivative is separate from the legacy 1120 capsule/guard.
-- It is an opening read copy of the same admitted seed, not an economic event.
-- Require protected review of actual role/catalog and no active season before install.
BEGIN;
DO $review_only$ BEGIN RAISE EXCEPTION 'COMPLETE_INVENTORY_V2_REVIEW_ONLY_UNBOUND'; END $review_only$;
DO $preflight$
BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='world_v2_postwar_projection_owner'
   AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR has_schema_privilege('world_v2_postwar_projection_owner','world_v2','CREATE')
 THEN RAISE EXCEPTION 'COMPLETE_V2_EXACT_OWNER_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT FROM pg_trigger t WHERE t.tgrelid='world_v2.postwar_office_projection_document'::regclass
    AND t.tgname='aa_chunked_projection_preactivation_guard'
    AND t.tgfoid=to_regprocedure('world_v2.guard_verified_chunked_projection_document()')
    AND t.tgenabled='O' AND NOT t.tgisinternal
    AND t.tgtype=7)
 THEN RAISE EXCEPTION 'COMPLETE_V2_LEGACY_GUARD_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure('world_v2.lock_postwar_source_revocation_fences(text)')
   AND pg_get_userbyid(p.proowner)='world_v2_revocation_fence_owner' AND p.prosecdef
   AND p.proconfig=ARRAY['search_path=pg_catalog']::text[]
   AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='5794cbf34e76865a634aedd04fd1df14108f0bd2bd14b78d1a2aff4a65461d09')
 OR NOT has_function_privilege('world_v2_postwar_projection_owner','world_v2.lock_postwar_source_revocation_fences(text)','EXECUTE')
 THEN RAISE EXCEPTION 'COMPLETE_V2_EXACT_FENCE_REQUIRED'; END IF;
END $preflight$;

CREATE TABLE world_v2.postwar_complete_inventory_capsule_v2 (
 world_id text NOT NULL,
 country_id text NOT NULL CHECK(country_id~'^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'),
 seed_fingerprint text NOT NULL,
 canonical_seed_sha256 text NOT NULL CHECK(canonical_seed_sha256~'^[a-f0-9]{64}$'),
 admission_ref text NOT NULL,
 industry_parent_ref text NOT NULL,
 trade_parent_ref text NOT NULL,
 legacy_sha256 text NOT NULL CHECK(legacy_sha256~'^[a-f0-9]{64}$'),
 full_sha256 text NOT NULL CHECK(full_sha256~'^[a-f0-9]{64}$'),
 full_rows jsonb NOT NULL CHECK(jsonb_typeof(full_rows)='array' AND jsonb_array_length(full_rows) BETWEEN 1 AND 100
      AND octet_length(full_rows::text)<=48000),
 CHECK(full_sha256=encode(sha256(convert_to(full_rows::text,'UTF8')),'hex')),
 PRIMARY KEY(world_id,country_id),
 FOREIGN KEY(world_id,seed_fingerprint) REFERENCES world_v2.opening_seed(world_id,seed_fingerprint),
 FOREIGN KEY(admission_ref) REFERENCES world_v2.runtime_opening_admission(admission_ref),
 FOREIGN KEY(industry_parent_ref,world_id) REFERENCES world_v2.postwar_office_projection_document(document_ref,world_id),
 FOREIGN KEY(trade_parent_ref,world_id) REFERENCES world_v2.postwar_office_projection_document(document_ref,world_id)
);
ALTER TABLE world_v2.postwar_complete_inventory_capsule_v2 OWNER TO world_v2_postwar_projection_owner;
ALTER TABLE world_v2.postwar_complete_inventory_capsule_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_v2.postwar_complete_inventory_capsule_v2 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON world_v2.postwar_complete_inventory_capsule_v2 FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY complete_v2_scoped_owner_select ON world_v2.postwar_complete_inventory_capsule_v2
 FOR SELECT TO world_v2_postwar_projection_owner USING(current_user='world_v2_postwar_projection_owner' AND world_id=current_setting('econmind.postwar_projection_world',true));
CREATE POLICY complete_v2_scoped_owner_insert ON world_v2.postwar_complete_inventory_capsule_v2
 FOR INSERT TO world_v2_postwar_projection_owner WITH CHECK(current_user='world_v2_postwar_projection_owner' AND world_id=current_setting('econmind.postwar_projection_world',true));
CREATE TRIGGER complete_v2_immutable BEFORE UPDATE OR DELETE ON world_v2.postwar_complete_inventory_capsule_v2
 FOR EACH ROW EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();
CREATE TRIGGER complete_v2_no_truncate BEFORE TRUNCATE ON world_v2.postwar_complete_inventory_capsule_v2
 FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();

-- Generated using actual native PG JSONB from the official release, NOT production rows.
-- SHA of native pin JSON: dee2101cae28ff70c1d0adef4e10f3481d04b37e7bc32407eb33d2c2fcf0d1db.
CREATE FUNCTION world_v2.complete_inventory_v2_pin(p_country text)
 RETURNS TABLE(country_id text,full_count integer,legacy_count integer,full_sha text,legacy_sha text,full_bytes integer)
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT * FROM (VALUES
  ('COUNTRY_01',9,7,'f260869c047e6274d42f78c7ab5adfe340402317dfa0397d7391d265ab01abf6','49fcfd923ac07e79bf1ca7fc252346a00c012d83aade68c35cb3cfcaf2ebd90b',5289),
  ('COUNTRY_02',10,8,'d7c06de39ac049b508a41ce03aeef162169410e47dbda7f1a489be7f73469814','9433cecd07942cb96a414830c986f7390fdf72fcfeb9feb91b4456a7cb46cf67',5828),
  ('COUNTRY_03',12,8,'f9f4a55537ab0c1a91de5bce1a0e3c1438be58ee06ba368f77e2de2fe2770412','22c814f611eaa988c1016fa3456eec0f2ad01cb4112475ee21c78cda276d6e5a',7234),
  ('COUNTRY_04',13,9,'96161d0f63b3452a9034222df6673716c7869a4b632e53bd219688551bcddb45','a179af4e6315c469c9cc74c2cad279f4e4c3039a6187cdf11627f65b35e45b8f',7794),
  ('COUNTRY_05',11,7,'95cfd029b8b42c22e3d0c796d2b6e5a2d338ec2e15d83e3b329914f4658282fd','4dd7b25e5af317c7810509e1b4c5573e82c6888788b574372086ccf5a6c1fcd6',6704),
  ('COUNTRY_06',11,7,'6d3561ed44fe68e5996b0561766f7e8fe22e8a1bf4b1e78d3b5b87d10b8cd86a','2494b3df30a6e7195b089dd9e1eb0b7ff00eda6af441201cdac783fd20ed0dda',6704),
  ('COUNTRY_07',12,8,'b40420f24f99c6dd7fa552b593aba139aa6421a3f43af26f63c80d748f59c787','4c3819ab422bf7c895f34c03eb5de71241da698af12ea31cca6a233b0155e574',7235),
  ('COUNTRY_08',12,8,'3befd3f90942122b7e329dab9157c77c5f25142c52cfa4417c4de709b14b72f9','59ffa672bb6908a9e1daafb5729dbe02e88256bc3e5a876d7b4738d0db6678dc',7232),
  ('COUNTRY_09',13,9,'f03aa4d50e6d52c4fdcb7f4f922fb8c53f04d9cb7f6d656ceae44f309016999d','3bcc83a4e0e9a9851965dc03fab91240dc0fe9c923a2ddd09ccff4131b495b35',7801),
  ('COUNTRY_10',14,10,'4c48c13843bec50a15ff959b272af62af056de763914855df3f0bb974573091e','211b70d46ec9455c373e66ffa3a83ea674d3221564321daa4d488af197158fae',8329),
  ('COUNTRY_11',11,9,'14f3e9972ad64fad4f7f1f1665e0375bc80cf4d38b4ad3da6e2aa07962b681cd','149d64de7e49635faae6e0d0b4bf8d66149b598ef17c1352265e417969187937',6353),
  ('COUNTRY_12',13,9,'d8b734a21c26cc7f3756d9b2c3313f8e09d3d622da5ff9faaf3e8a6824036b1f','c3961b9122841a67f5a3c8138c776493f45dc62c7196cbcfbc8c6625352ffd86',7786),
  ('COUNTRY_13',15,11,'c233dc0990bb711a8c6a9d3b46ff0900066ee88c8b58db92ce810eb07ef8ff40','31aa44ffee75486a3d77905bc1df4a5a065f80a6bbcf2524c9720d77894a095a',8873),
  ('COUNTRY_14',13,9,'511b9a2cfd6fd20083903480226f17925f577525de76913162240568975c6b6b','6b60c232e9602c6bf7121b75b5af5665341bf91ea1350cabfe1d7cc9e853bfdc',7788),
  ('COUNTRY_15',13,9,'ed51054994196b9e008e5987b9093e0cb6b40071a41f7c3c05110a934951cc1d','cb812be975c327fe927d731d1236f5c0f5a7978c8ffe22f23184998a06061d45',7780),
  ('COUNTRY_16',13,9,'ecad8e635be57454963ecf82e0db584bd617b62b1ad0580d217ef28ab99349ce','0633d266e030bc26ffeec73a99013433509802c941a1505269b79f39f56c286d',7780),
  ('COUNTRY_17',12,10,'8dd2349ec77f3f277beadaaa94f6e28016abb08a3f5e8d092798fd7148148f9c','a9e4013e1ab3beb14fcb091cade30059323106e52aed85383edd5596aefb1cf4',6917),
  ('COUNTRY_18',12,10,'f63738ac24ac5333cbe30bba4813f24e119085814185209bb9b843838e8e4526','269aa84d75708ea2f77341a909edf168462d44f592528fbc4852766eb86bb173',6928),
  ('COUNTRY_19',10,8,'8a70be145c39a1e46f9f32f6cc6b4d1e0bf2f1c0f3a0bddf16e1e84cf76eb047','ebac5e18e4f66f8d4837888bd6c0b80b1f57256812de95b75d0b64a9f7b26112',5826),
  ('COUNTRY_20',14,10,'4a69f102165a639f2454f83ea2ba6bc4bdfe4481d23f35a7ab2b4357575c8e9a','3abf7f39e304b3d73ecd003174865df2298412947c47d23745c40efe0e0ff6f9',8341),
  ('COUNTRY_21',13,9,'21c2ad09725b77d081f326e2de75816b0fe28e931e707a3c7f54e253fd469f65','d380a38859d63e15a56719164c9bc5061a5c2bb120bb3bd4445e211033fa3146',7793),
  ('COUNTRY_22',11,9,'91890fc1a1f3f4563fed116cfa32a26df067bb7afa5d031cd83806a48fe2af09','431388248891b06d54f2a42be37c443ed4fc83715334a63e2300c06bc0ae0664',6377),
  ('COUNTRY_23',15,11,'f20c8f5496afc2a06ecb99c5ed673131c2ccb1206891f497c4e899c1f6c59ba0','21cdfd62216c415c7860b0678a8c747be42b077bc46b8e005a00e382d458517c',8871),
  ('COUNTRY_24',12,8,'cf957a8abefc0b8f074dfbe2ef8fc8d7c5c0a95715ed8810587794ee1855ea5d','24e20b135aec6c6ed982034e6d81c27bd1fe55f7debde9eded7066660a3887e9',7237),
  ('COUNTRY_25',12,10,'b2d0f58e1dbf57eaa28ea236922dbd8a273415b343181dd89a4a78f37e2d7e45','be02faf903d7bc0c5f3ab423e0fd4d734ee5956b2b500f7cacbd132b7795a8c6',6924),
  ('COUNTRY_26',14,10,'6c789561630a2dd8da247d8b08af1f9e8ee06982bf346c0b76a1cf102bb0b601','15eec543602798840fe5571402e93dc0dd1f0f568097bbc31ef64e11149ad10b',8335),
  ('COUNTRY_27',13,9,'41826e967a63c7419e4f7a944e1d553b1993bbe19aa9539760fb0162b4dd24d3','46d2dee0dd69049aa03cbffa689a319038d67f8ebad68150fbfeab28188b1f01',7797),
  ('COUNTRY_28',13,9,'069c626f2f68b7929381ebc756a51e81e3686340347658afabf2f78a1cb2f579','52d5d0b59b99f27ff6f6c18d4d179e4884f8fe4f284ec204324438f0a16dc468',7783),
  ('COUNTRY_29',13,9,'991e326e2889ec84bac05129247f77137a87b60fe1f48adbff01ff41b8c83110','f3a2c65f6ed4f076b5d167e8dbd92fce7d1fe99b44dcf34136dd65817cf411d5',7793),
  ('COUNTRY_30',13,9,'d198d4b8c1eba9f2cee85250e90e1d9647abed66ed1cc2efa91f19464d008d7f','5a4b79b119fda9c4ffccd96d3ff912d70c9dd75d1a1eebca5b6d7c0b6d6927ca',7797),
  ('COUNTRY_31',13,9,'8469b483a60f77c57d0487fecf3ca7c0584fd572e007b3dcb4e68182d0e7ac23','cb656b149e73dbff7a6af1d504c2f2a2d66ed35ddb1be777b9904b1ecf167d88',7784),
  ('COUNTRY_32',13,9,'a32cab4f9930a08739ecddfb234225e943f237a76611ea189e8a5eba38732f17','4493ed48070f9ab47991cf6400fab7ddf78175750d25d7713c87ac19bf497c20',7795),
  ('COUNTRY_33',11,7,'40896fb63d213beb6aa17f6496fa25e72ab3999ee90490bd18e22704b4d80023','19eeb19957dde065b00408175d00fc0290480183909359e4db56a49b3b3c2fbd',6702),
  ('COUNTRY_34',11,7,'39c7620af0eb752532d8f9a69aaf3e6ae9577fffa0b5628db7168c96d5056bd5','e88e968b07e8751ae218849aa546854aa185f33981106ad71072bbe95973a6b0',6701),
  ('COUNTRY_35',13,9,'96446bd09f0981db504aa09c39a17cf1ca5fbb72dd9e18507bd737263fa4896f','30ba215c27cbc5db22d56aa7e992431572950bc4228b1216080ed55d7ae1d1a9',7787),
  ('COUNTRY_36',11,9,'45dcb2db578117c200ba1c7f38cabea98e4f1b9f34221463d283cd6ac9d95fdd','f8799f540d69bfd85c5f62cdea8ad426c1a8f3d56ccb9680710c504ce3ccd46b',6364),
  ('COUNTRY_37',12,10,'1f8642d426b35599f07b4ce119a4f7834a5bdd27c44d76eabe52497e5523387d','aeb81df58a8b7b0dc4110465d69db526697e9d6100d9a77bf17c609af7a49d80',6924),
  ('COUNTRY_38',12,8,'4a1921665433673a987e55c63a2dfcd4933e9a6f324b38f15ea3413c246d32c1','9d53bcf585710a00a3dfe9856d0573d39f90d37adb8a6b3b17a7c4099082d62f',7242),
  ('COUNTRY_39',13,9,'95a5b33baafb1bfbb9e3e75c4ecccc55b949b3a36ee0973f93ec0d3bf03fb601','106d3b2f240252415ddb8670ea3e38941327755508f3649420feed729d64c7b3',7796),
  ('COUNTRY_40',12,8,'8f8ed6a6ff2e6866ec216688366508354ba0b4f06289ec17340316b0a164e7f6','72716ea7f0300788205fbc55fb4bf55a5ae12f304ec4a89a77a4d90d45bb214d',7238),
  ('COUNTRY_41',13,9,'f643e1645b23dfea24b9d9af9509806f8478b1d019ace44546e0229dccff7570','2476ce93a4cfb783f3ceda0ff79c0486bf61c81cc0990c1501f56e41a9a60b92',7798),
  ('COUNTRY_42',12,10,'92e31753f91e16e00231fc82d30df459679ed59e81a1d860f6c672fad1a8efb1','7a1a964a24c2128a023dc509166f86fb65ae04cf068e798f344be72013427644',6912),
  ('COUNTRY_43',11,9,'90b7a3441095d58b9824e2640d931223c3820112e115a298004dfe3efa309380','c347eaacaca423805161da080d6b8011a7167fe1770f265e85a3f93cacccb332',6378),
  ('COUNTRY_44',14,10,'4b7efd157cd0cd886dc1a107ad23e8859ace3a691f76118f708d276960184672','13e6a68c0a332076ce72ef48ea13d06c1a1d5c4c0bea14b92c933451391d2eb4',8327),
  ('COUNTRY_45',13,9,'d89302b0c2add11ed676ef83f60f6211728f6cb7a129b4f4ac7759cbf3321681','489d7a02ebff649d395cdac7b079f60740095d02b54c584824de399904bcc952',7798),
  ('COUNTRY_46',12,8,'7787444802a388d6b21cb29ed98a19798ab2a0d5c879d490c6f9a4f491934ebf','3cf3d5502a0e82479f9eafaf9756178046308f510550bf268c16d09f7a1df058',7235),
  ('COUNTRY_47',11,7,'f21f1a05f4ba8fe4d64558d3052dca4cebf145389be74c2bfcc530ef7830ccd7','97d5c267a7973ec13b22136bfa4392f6de1cb18245743c5efae6bebe0f4fc6ed',6702),
  ('COUNTRY_48',12,10,'d81162d7de2b2edf2b8222e48e662e850fe55e5b02418fb86f0ed20d4f094907','01616e7cc717a68c22c006db898b6f1df86286bdaa86001204430abc9f187cc6',6923),
  ('COUNTRY_49',14,10,'c93e9a9dcb68460a4c18280ebd9d366dc7546fbb01294df83c9b732d43b56065','46ec2f92f840b272ab13fd0e968ebd03a930504efdcb61d6966db5aa30f9f1a8',8329),
  ('COUNTRY_50',13,9,'a5b099f0875e94491a18b4eccd8ab6342ae031ed468b602adf2d0dea78fba186','7b52b1336f304e58df144fb9464c4a5719b118c2ed1141a4f906863b47c6e13b',7772),
  ('COUNTRY_51',14,10,'205155758b3bb73754b6d4eb9d6df8eaecda76da5045b02dab22e3282342322d','ff5444cbffbb893488352baa4601245bce8ad350ba1e23b97ad94b6636b9c65e',8330),
  ('COUNTRY_52',11,9,'30c89d520b4b6c20597f703eb207b3c35a8770dccd23e38e0355a589e71feccd','f30a90ffa8630163a67b3b617243a60962293b14987525706bd3cedaa399ac16',6359),
  ('COUNTRY_53',12,8,'1f0905be2859efc16c3425ce28bfbdf8e2fc4dfbce92b4b4ae79110d6f780e79','4d58a37def68b3be9ec811694b3a387ee5c3e6589059cf4376f803ef2166afe5',7257),
  ('COUNTRY_54',12,8,'7b46f5b67f99b9fd44f0be6e53675a834efc6cb8fc7deaffdf1d7d76ec688531','814c32b8284a671501bb09b4b6e91d364b1b9634770ff11cceafc527073507da',7241),
  ('COUNTRY_55',11,9,'3e64c68eaf384934b6729667d8db9a10918e7373bb3e70611289bbef1b4d2f46','31969e605b8618ef05ae89dd76b75fafa3a70648b2cda91bc358a8fe12467e15',6363),
  ('COUNTRY_56',13,9,'99eb26aa731af9db859e4edf25a83c9bdb1bf4803be5f13d6be97cc9704657cb','6f7da322d670ba53cb8428dddd1fdefb31f038b712ff96867e78d7c018026a70',7777),
  ('COUNTRY_57',14,10,'51f0c5d9f28c316847d86f7f3df0859b58eec4c622e23c04d535e44f52acf77e','262dfdf2893a7bf51bcc34c7fba7be8130fdfc7b6b527d6477a9c46ca5a5a490',8331),
  ('COUNTRY_58',11,7,'1102706f2d6ad69f5e20db17f435be507db4469bc9fbda3ffd30c086c26f8724','b480a82db588be19af128d7c804e51929fcf7bbcb236112618f0639d0e5c2e0c',6711),
  ('COUNTRY_59',12,10,'0579f4a7e514b2f3231bc7d67c11214f53b31589f72f3317293c387b63e5dbf7','857ae51930f685baf013fceed8a3b0c200c4850b30f337faa0c6fade337b5e5b',6912),
  ('COUNTRY_60',12,8,'b03f5c92eba578f538769b6d16edecd128417d86bdf697d9f00a1f4f9f9c4061','b11eef40bd5465323f87ec10f70b4f75d6fac2e03afe377fc6e2e4fa6bb8879b',7251),
  ('COUNTRY_61',12,8,'bb045fee269dca145ebd5d8a577e9ceb127c8e95db5da1c94e9d09cca318baae','d6c579edaa023e8be071021ef4940bffd7ba9d51fa5cb0038e92c1a66548db6b',7241),
  ('COUNTRY_62',12,8,'df2c99609690b38c2ee7ca0a8f2fbee46c92ddf7202615819c9eb54e4b8940f4','efb2b46b31cdfe9b50b3281b5382dc56ff1b87afa4d6b3e21d88ac031d45130a',7245),
  ('COUNTRY_63',14,10,'7196e4fce31e7a66fd425c10c59983831c6dc0aef2e1ec7fcee308631c8be0ec','059666ad3a0cb473c762953ecb5a6eb4685ba442fe160fcb0bb73dc980ad9d4d',8342),
  ('COUNTRY_64',12,8,'aa1f706a3dc5de9e524b207c37ccca1b086013142c52f0c7beed4ffba72eadd3','5df2e4368da97e06133260ac831a034378a57902dc5499ecdf2b6f3cfce1170a',7243),
  ('COUNTRY_65',13,9,'9780ca1dfc19383d9e4d30080b60e61a9260573cbd25dee85105f6051fbfe41d','8c85273d5b2383b0700360ef9bb47cc496534491b2144994dd4f682e25b062aa',7786),
  ('COUNTRY_66',13,9,'fc0c557746ea177ce05b3395ff6b8dbbf2933338d1316ed33d1778cdd44c3b6e','ea1ecbf1fc6f43e0759b380f059fcecaa7fe773135ecbeacfb69aef60bc890ec',7779),
  ('COUNTRY_67',13,9,'e55623fbed30ad80a5d57ab6c888509a63496b88049880f2f49af1b334782105','f7d03114ec6eb636d451360e8e27ce01df3e334871b765adfca13010ee08141c',7782),
  ('COUNTRY_68',13,9,'f739f0e7cc68f491ed72040eb1fa4a6424979614666eba5679f0c70460a05cff','639beb29f1452c83294fb65bb0b36ae43ec7ec84c14e454f42d6cd077911df58',7794),
  ('COUNTRY_69',11,9,'8328e391f98253daf28ef8cd212ed1d635846563692a9dd723a0ae15a43098d0','102bfc31d7adcbb707d74f05518dd3a117dacf5dfc856e1971088d1eea51e64b',6384),
  ('COUNTRY_70',10,8,'cc1c6d255871bf03eb77c1a96d41a6adeceb2a951f62932d93bbf212e841fd58','c1d24e9273e4ea616f521e5d2d14f0544566213e1b4ffb22c1d4f244f3a5850d',5838)
 ) AS v(country_id,full_count,legacy_count,full_sha,legacy_sha,full_bytes) WHERE v.country_id=p_country
$$;
ALTER FUNCTION world_v2.complete_inventory_v2_pin(text) OWNER TO world_v2_postwar_projection_owner;
REVOKE ALL ON FUNCTION world_v2.complete_inventory_v2_pin(text) FROM PUBLIC,anon,authenticated,service_role;

-- Parent is required to equal the full exact original financial subset, not merely
-- a subset of the new rows. Keep exact old document/page and revocations intact.
CREATE FUNCTION world_v2.complete_inventory_v2_parent(p_world text,p_country text,p_office text,p_admission text,p_fingerprint text,p_canonical text,p_legacy_sha text,p_legacy_count integer)
 RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE d record; assembled jsonb; pages integer; valid boolean;
BEGIN
 IF p_office NOT IN ('INDUSTRY','TRADE') THEN RAISE EXCEPTION 'COMPLETE_V2_OFFICE'; END IF;
 SELECT * INTO STRICT d FROM world_v2.postwar_office_projection_document x
 WHERE x.world_id=p_world AND x.country_id=p_country AND x.office_id=p_office
   AND x.dataset='opening-inventory-entries' AND x.projection_version='postwar-office-projection.v1'
   AND x.seed_fingerprint=p_fingerprint AND x.canonical_seed_sha256=p_canonical AND x.admission_ref=p_admission
   AND x.world_version=0 AND x.event_sequence=0;
 IF d.document_sha256 IS DISTINCT FROM p_legacy_sha OR d.total_rows IS DISTINCT FROM p_legacy_count OR
 EXISTS(SELECT FROM world_v2.postwar_office_projection_revocation v WHERE v.world_id=p_world AND v.document_ref=d.document_ref)
 THEN RAISE EXCEPTION 'COMPLETE_V2_PARENT_PIN_OR_REVOCATION'; END IF;
 SELECT count(*),coalesce(bool_and(p.page_index=p.expected_index AND p.row_offset=p.expected_offset
    AND p.row_count=jsonb_array_length(p.rows_text::jsonb)
    AND p.page_sha256=encode(sha256(convert_to(p.rows_text,'UTF8')),'hex')),false)
 INTO pages,valid FROM (
  SELECT q.*,row_number() OVER(ORDER BY q.page_index)-1 AS expected_index,
   coalesce(sum(q.row_count) OVER(ORDER BY q.page_index ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS expected_offset
  FROM world_v2.postwar_office_projection_page q WHERE q.document_ref=d.document_ref
 ) p;
 IF pages IS DISTINCT FROM d.page_count OR NOT valid THEN RAISE EXCEPTION 'COMPLETE_V2_PARENT_PAGES'; END IF;
 SELECT coalesce(jsonb_agg(x.value ORDER BY p.row_offset,x.ordinality),'[]'::jsonb) INTO assembled
 FROM world_v2.postwar_office_projection_page p CROSS JOIN LATERAL jsonb_array_elements(p.rows_text::jsonb) WITH ORDINALITY x
 WHERE p.document_ref=d.document_ref;
 IF jsonb_array_length(assembled)<>p_legacy_count OR encode(sha256(convert_to(assembled::text,'UTF8')),'hex')<>p_legacy_sha
 THEN RAISE EXCEPTION 'COMPLETE_V2_PARENT_CONTENT'; END IF;
 RETURN d.document_ref;
END $$;
ALTER FUNCTION world_v2.complete_inventory_v2_parent(text,text,text,text,text,text,text,integer) OWNER TO world_v2_postwar_projection_owner;
REVOKE ALL ON FUNCTION world_v2.complete_inventory_v2_parent(text,text,text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION world_v2.publish_complete_inventory_v2(p_world text,p_country text,p_rows jsonb)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE effective name;a record;s record;p record;legacy jsonb;industry_ref text;trade_ref text;
 existing world_v2.postwar_complete_inventory_capsule_v2%rowtype;
BEGIN
 effective:=CASE WHEN current_setting('role')='none' THEN session_user ELSE current_setting('role')::name END;
 IF NOT pg_has_role(effective,'world_v2_postwar_projection_publisher','MEMBER')
 OR pg_has_role(effective,'world_v2_postwar_projection_owner','MEMBER')
 OR pg_has_role(effective,'world_v2_postwar_projection_reader','MEMBER')
 THEN RAISE EXCEPTION 'COMPLETE_V2_PUBLISHER_REQUIRED' USING ERRCODE='42501'; END IF;
 IF current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') THEN RAISE EXCEPTION 'COMPLETE_V2_ISOLATION'; END IF;
 IF p_world IS DISTINCT FROM 'WORLD_POSTWAR_GCU_OPENING_20261029_V1' THEN RAISE EXCEPTION 'COMPLETE_V2_WORLD'; END IF;
 SELECT * INTO STRICT p FROM world_v2.complete_inventory_v2_pin(p_country);
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) IS DISTINCT FROM p.full_count
 OR octet_length(p_rows::text) IS DISTINCT FROM p.full_bytes OR encode(sha256(convert_to(p_rows::text,'UTF8')),'hex') IS DISTINCT FROM p.full_sha
 THEN RAISE EXCEPTION 'COMPLETE_V2_OFFICIAL_PIN'; END IF;
 SELECT coalesce(jsonb_agg(r.value ORDER BY r.ordinality),'[]'::jsonb) INTO legacy FROM jsonb_array_elements(p_rows) WITH ORDINALITY r
 WHERE r.value->>'sourceId'='SOURCE_POSTWAR_FINANCIAL_V1';
 IF jsonb_array_length(legacy)<>p.legacy_count OR encode(sha256(convert_to(legacy::text,'UTF8')),'hex')<>p.legacy_sha
 THEN RAISE EXCEPTION 'COMPLETE_V2_LEGACY_PIN'; END IF;
 PERFORM world_v2.lock_postwar_source_revocation_fences(p_world);
 PERFORM set_config('econmind.postwar_projection_world',p_world,true);
 PERFORM 1 FROM world_v2.world_head h WHERE h.world_id=p_world AND h.world_version=0 AND h.event_sequence=0 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COMPLETE_V2_H0_REQUIRED'; END IF;
 SELECT * INTO STRICT a FROM world_v2.postwar_projection_admission_header(p_world);
 PERFORM 1 FROM world_v2.runtime_admission_publication_permit q WHERE 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref FOR SHARE;
 IF NOT FOUND OR EXISTS(SELECT FROM world_v2.runtime_admission_publication_revocation r JOIN world_v2.runtime_admission_publication_permit q USING(authorization_id) WHERE 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref)
 THEN RAISE EXCEPTION 'COMPLETE_V2_ADMISSION_REVOKED'; END IF;
 SELECT * INTO STRICT s FROM world_v2.opening_seed WHERE world_id=p_world;
 IF s.payload_storage IS DISTINCT FROM 'CHUNKED' OR s.canonical_payload IS NOT NULL
 OR s.seed_id IS DISTINCT FROM 'SEED_POSTWAR_GCU_OPENING_20261029_V1' OR s.seed_id IS DISTINCT FROM a.seed_id
 OR s.seed_fingerprint IS DISTINCT FROM 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
 OR s.seed_fingerprint IS DISTINCT FROM a.seed_fingerprint
 OR NOT EXISTS(SELECT FROM world_v2.opening_seed_payload_manifest m
    WHERE m.world_id=p_world AND m.seed_fingerprint=s.seed_fingerprint
      AND m.canonical_sha256='fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
      AND m.replay_sha256=encode(sha256(convert_to(s.replay_binding,'UTF8')),'hex')
      AND m.chunk_count=62 AND m.chunk_count=(SELECT count(*) FROM world_v2.opening_seed_payload_chunk z WHERE z.world_id=p_world)
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(m.expected_chunks) x(spec) WHERE NOT EXISTS
        (SELECT FROM world_v2.opening_seed_payload_chunk z WHERE z.world_id=p_world AND z.ordinal=(x.spec->>0)::int AND z.chunk_sha256=x.spec->>2)))
 THEN RAISE EXCEPTION 'COMPLETE_V2_IMMUTABLE_SOURCE_REQUIRED'; END IF;
 industry_ref:=world_v2.complete_inventory_v2_parent(p_world,p_country,'INDUSTRY',a.admission_ref,s.seed_fingerprint,'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',p.legacy_sha,p.legacy_count);
 trade_ref:=world_v2.complete_inventory_v2_parent(p_world,p_country,'TRADE',a.admission_ref,s.seed_fingerprint,'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',p.legacy_sha,p.legacy_count);
 SELECT * INTO existing FROM world_v2.postwar_complete_inventory_capsule_v2 x WHERE x.world_id=p_world AND x.country_id=p_country;
 IF FOUND THEN
  IF existing.full_sha256 IS DISTINCT FROM p.full_sha OR existing.legacy_sha256 IS DISTINCT FROM p.legacy_sha
   OR existing.admission_ref IS DISTINCT FROM a.admission_ref OR existing.seed_fingerprint IS DISTINCT FROM s.seed_fingerprint
   OR existing.canonical_seed_sha256 IS DISTINCT FROM 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
   OR existing.industry_parent_ref IS DISTINCT FROM industry_ref OR existing.trade_parent_ref IS DISTINCT FROM trade_ref
   OR existing.full_rows IS DISTINCT FROM p_rows THEN RAISE EXCEPTION 'COMPLETE_V2_IMMUTABLE_CONFLICT'; END IF;
  RETURN p.full_sha;
 END IF;
 INSERT INTO world_v2.postwar_complete_inventory_capsule_v2 VALUES(p_world,p_country,s.seed_fingerprint,'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',a.admission_ref,industry_ref,trade_ref,p.legacy_sha,p.full_sha,p_rows);
 RETURN p.full_sha;
END $$;
ALTER FUNCTION world_v2.publish_complete_inventory_v2(text,text,jsonb) OWNER TO world_v2_postwar_projection_owner;
REVOKE ALL ON FUNCTION world_v2.publish_complete_inventory_v2(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.publish_complete_inventory_v2(text,text,jsonb) TO world_v2_postwar_projection_publisher;

-- Internal STATIC opening-source primitive; it does not represent current inventory
-- and may return the immutable opening snapshot after H0. The separately reviewed
-- existing H0 client adapter checks actual head before this call. No client, generic publisher, or runtime-wide
-- authority. Existing authorized read endpoints must separately pin/adapt their
-- current bodies; no fall back to legacy incomplete inventory.
CREATE FUNCTION world_v2.read_complete_inventory_v2(p_world text,p_country text,p_office text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c record;a record;p record;
BEGIN
 IF p_world IS DISTINCT FROM 'WORLD_POSTWAR_GCU_OPENING_20261029_V1' OR p_office IS NULL OR p_office NOT IN ('INDUSTRY','TRADE')
 THEN RAISE EXCEPTION 'COMPLETE_V2_SCOPE' USING ERRCODE='42501'; END IF;
 PERFORM set_config('econmind.postwar_projection_world',p_world,true);
 SELECT * INTO STRICT c FROM world_v2.postwar_complete_inventory_capsule_v2 x WHERE x.world_id=p_world AND x.country_id=p_country;
 SELECT * INTO STRICT a FROM world_v2.postwar_projection_admission_header(p_world);
 SELECT * INTO STRICT p FROM world_v2.complete_inventory_v2_pin(p_country);
 IF c.admission_ref IS DISTINCT FROM a.admission_ref OR c.seed_fingerprint IS DISTINCT FROM a.seed_fingerprint
 OR c.full_sha256 IS DISTINCT FROM p.full_sha OR c.legacy_sha256 IS DISTINCT FROM p.legacy_sha
 OR encode(sha256(convert_to(c.full_rows::text,'UTF8')),'hex') IS DISTINCT FROM p.full_sha
 OR EXISTS(SELECT FROM world_v2.runtime_admission_publication_revocation r JOIN world_v2.runtime_admission_publication_permit q USING(authorization_id)
      WHERE 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref)
 THEN RAISE EXCEPTION 'COMPLETE_V2_READ_PIN'; END IF;
 IF c.canonical_seed_sha256 IS DISTINCT FROM 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
 OR world_v2.complete_inventory_v2_parent(p_world,p_country,'INDUSTRY',a.admission_ref,c.seed_fingerprint,c.canonical_seed_sha256,p.legacy_sha,p.legacy_count) IS DISTINCT FROM c.industry_parent_ref
 OR world_v2.complete_inventory_v2_parent(p_world,p_country,'TRADE',a.admission_ref,c.seed_fingerprint,c.canonical_seed_sha256,p.legacy_sha,p.legacy_count) IS DISTINCT FROM c.trade_parent_ref
 THEN RAISE EXCEPTION 'COMPLETE_V2_READ_PARENT'; END IF;
 RETURN c.full_rows;
END $$;
ALTER FUNCTION world_v2.read_complete_inventory_v2(text,text,text) OWNER TO world_v2_postwar_projection_owner;
REVOKE ALL ON FUNCTION world_v2.read_complete_inventory_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role,world_v2_postwar_projection_publisher,world_v2_postwar_projection_reader;
-- Deliberately not granted to new consumers here. A separately reviewed
-- existing owner-to-owner call path must prove source and caller scope.
COMMIT;
