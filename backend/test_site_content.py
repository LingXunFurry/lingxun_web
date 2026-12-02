import unittest

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.database import Base
from app.main import ensure_site_content, migrate_pixel_editor_labels
from app.models import SiteContent
from app.routers.admin import admin_list_site_content, update_site_content
from app.schemas import SiteContentPatch
from app.site_content import iter_default_site_content


class SiteContentTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_defaults_unique_and_seed_idempotent(self):
        defaults = list(iter_default_site_content())
        self.assertEqual(len(defaults), len({item['key'] for item in defaults}))
        ensure_site_content(self.db)
        original = [(row.id, row.key, row.value) for row in self.db.scalars(select(SiteContent)).all()]
        ensure_site_content(self.db)
        self.assertEqual(original, [(row.id, row.key, row.value) for row in self.db.scalars(select(SiteContent)).all()])
        self.assertEqual(len(defaults), len(original))

    def test_seed_preserves_custom_and_explicit_empty_values(self):
        ensure_site_content(self.db)
        rows = self.db.scalars(select(SiteContent).limit(2)).all()
        for row, value in zip(rows, ['Custom\nmultiline content', '']):
            update_site_content(row.id, SiteContentPatch(value=value), _='test', db=self.db)
        ensure_site_content(self.db)
        self.assertEqual(rows[0].value, 'Custom\nmultiline content')
        self.assertEqual(rows[1].value, '')
        self.db.expire_all()
        self.assertEqual(self.db.get(SiteContent, rows[1].id).value, '')

    def test_partial_seed_keeps_unknown_content(self):
        custom = SiteContent(key='custom.local', label='Custom', value='Kept')
        self.db.add(custom)
        self.db.commit()
        ensure_site_content(self.db)
        self.db.refresh(custom)
        self.assertEqual(custom.value, 'Kept')
        self.assertEqual(len(self.db.scalars(select(SiteContent)).all()), len(list(iter_default_site_content())) + 1)

    def test_missing_record_is_404(self):
        with self.assertRaises(HTTPException) as error:
            update_site_content(999, SiteContentPatch(value='x'), _='test', db=self.db)
        self.assertEqual(error.exception.status_code, 404)

    def test_pixel_editor_keeps_retired_copy_and_edits_current_art(self):
        ensure_site_content(self.db)
        retired = self.db.scalar(select(SiteContent).where(SiteContent.key == 'hero.body'))
        retired.value = '原来的首屏文案'
        side_art = SiteContent(key='gallery.side_left', group_name='画廊页', label='左侧摆件', value='/uploads/old-prop.webp', content_type='image')
        self.db.add(side_art)
        self.db.commit()
        fields = {item.key: item for item in admin_list_site_content(_='test', db=self.db)}
        self.assertNotIn(retired.key, fields)
        self.assertEqual(self.db.get(SiteContent, retired.id).value, '原来的首屏文案')
        self.assertNotIn(side_art.key, fields)
        self.assertEqual(self.db.get(SiteContent, side_art.id).value, '/uploads/old-prop.webp')
        image = fields['gallery.scene_art']
        self.assertEqual(image.content_type, 'image')
        update_site_content(image.id, SiteContentPatch(value='/uploads/replacement.webp'), _='test', db=self.db)
        ensure_site_content(self.db)
        self.assertEqual(self.db.get(SiteContent, image.id).value, '/uploads/replacement.webp')

    def test_pixel_copy_migration_updates_the_shipped_hint_and_keeps_edits(self):
        ensure_site_content(self.db)
        field = self.db.scalar(select(SiteContent).where(SiteContent.key == 'hero.scroll_hint'))
        field.value = '向下翻页'
        self.db.commit()
        migrate_pixel_editor_labels(self.db)
        self.assertEqual(field.value, '角色介绍')
        field.value = '自定义入口文字'
        self.db.commit()
        migrate_pixel_editor_labels(self.db)
        self.assertEqual(field.value, '自定义入口文字')

    def test_restored_title_art_keeps_its_existing_image(self):
        ensure_site_content(self.db)
        art = self.db.scalar(select(SiteContent).where(SiteContent.key == 'gallery.scene_art'))
        art.label = '画廊页背景插画'
        art.value = '/uploads/existing-art.webp'
        self.db.commit()
        migrate_pixel_editor_labels(self.db)
        fields = {item.key: item for item in admin_list_site_content(_='test', db=self.db)}
        self.assertEqual(fields['gallery.scene_art'].label, '标题卡片右侧插画')
        self.assertEqual(fields['gallery.scene_art'].value, '/uploads/existing-art.webp')

    def test_patch_requires_explicit_value(self):
        for payload in [{}, {'value': None}]:
            with self.assertRaises(ValidationError):
                SiteContentPatch.model_validate(payload)
        self.assertEqual(SiteContentPatch(value='').value, '')


if __name__ == '__main__':
    unittest.main()
