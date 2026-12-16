// The drive's words, English and Korean: the shelf (DriveView) and the dialogs that pick from it (pickFile, pickFolder)
export const en = {
  files: 'My files', search: 'Search My files', list: 'List', grid: 'Icons', view: 'View', recent: 'Recent', newFolder: 'New folder', upload: 'Upload',
  folderName: 'Folder name', make: 'Make', cancel: 'Cancel', open: 'Choose', save: 'Save here', chooseFile: 'Choose a file', chooseFiles: 'Choose files', chooseFolder: 'Choose a folder',
  name: 'Name', changed: 'Changed', size: 'Size', sort: 'Sort by', locked: 'Locked', empty: 'Nothing here yet.', emptyFiles: 'No files to choose here.', emptyFolders: 'No folders here.', none: 'Nothing found.', noRecent: 'Nothing used lately.',
  willMake: 'This folder is made as you save.', failed: 'Couldn’t read your files.', again: 'Try again', didFail: 'That didn’t work. Please try again.', taken: 'There’s already a folder of that name.',
  fileName: 'File name', uploading: 'Uploading {name}…', full: 'There’s no room left in your storage.', clash: '“{name}” is already there.', clashText: 'Save it as a new version of that file, or keep both?',
  version: 'New version', both: 'Keep both', back: 'Back', more: 'More', up: 'Up one folder', needName: 'Give it a name.', chosen: '{n} chosen', rename: 'Rename', remove: 'Delete', undo: 'Undo', removed: '“{name}” is in the trash.', removedN: '{n} are in the trash.', badName: 'A name can’t have / or \\ in it.', takenName: 'That name is taken here.',
  usedTitle: '“{name}” is used elsewhere', usedTitleN: 'Some of these {n} are used elsewhere', usedText: 'In the trash, it won’t open there until it’s restored:', usedMore: 'and {n} more', usedIn: '{app}: used in {n}',
  lock: 'Lock with my vault', clashLocked: 'As a new version, locked, its earlier versions are deleted. Or keep both?',
} as const
export type DriveWord = keyof typeof en
export const ko: Record<DriveWord, string> = {
  files: '내 파일', search: '내 파일에서 찾기', list: '목록', grid: '아이콘', view: '보기', recent: '최근', newFolder: '새 폴더', upload: '올리기',
  folderName: '폴더 이름', make: '만들기', cancel: '취소', open: '선택', save: '여기에 저장', chooseFile: '파일 선택', chooseFiles: '파일 선택', chooseFolder: '폴더 선택',
  name: '이름', changed: '바뀐 날', size: '크기', sort: '정렬', locked: '잠긴 파일', empty: '아직 아무것도 없습니다.', emptyFiles: '여기에는 고를 파일이 없습니다.', emptyFolders: '여기에는 폴더가 없습니다.', none: '찾은 것이 없습니다.', noRecent: '최근에 쓴 파일이 없습니다.',
  willMake: '저장할 때 이 폴더를 만듭니다.', failed: '파일을 불러오지 못했습니다.', again: '다시 시도', didFail: '처리하지 못했습니다. 다시 시도해 주세요.', taken: '같은 이름의 폴더가 이미 있습니다.',
  fileName: '파일 이름', uploading: '{name} 올리는 중…', full: '저장 공간이 부족합니다.', clash: '‘{name}’ 파일이 이미 있습니다.', clashText: '그 파일의 새 버전으로 저장할까요, 둘 다 둘까요?',
  version: '새 버전으로', both: '둘 다 두기', back: '뒤로', more: '더 보기', up: '위 폴더로', needName: '이름을 적어 주세요.', chosen: '{n}개 선택', rename: '이름 바꾸기', remove: '삭제', undo: '실행 취소', removed: '“{name}”을(를) 휴지통으로 옮겼습니다.', removedN: '{n}개를 휴지통으로 옮겼습니다.', badName: '이름에 / 나 \\ 는 쓸 수 없습니다.', takenName: '여기에 같은 이름이 이미 있습니다.',
  usedTitle: '“{name}”은(는) 다른 곳에서 쓰고 있습니다', usedTitleN: '이 {n}개 중 다른 곳에서 쓰는 것이 있습니다', usedText: '휴지통에 있는 동안에는 되살릴 때까지 그곳에서 열리지 않습니다:', usedMore: '그 밖에 {n}곳', usedIn: '{app}: {n}곳에서 사용',
  lock: '보관함으로 잠그기', clashLocked: '새 버전으로 잠가서 저장하면 이전 버전들은 지워집니다. 아니면 둘 다 둘까요?',
}
export type Lang = 'en' | 'ko'
export const say = (lang: Lang) => (key: DriveWord, vars: Record<string, string | number> = {}) =>
  (lang === 'ko' ? ko : en)[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''))
