import {PropsWithChildren} from 'react';
import {Link} from 'wouter';
import {CategoryIconContainer} from '../panes/grid';

type Props = PropsWithChildren<{
  path: string;
  selected: boolean;
  disabled?: boolean;
  label: string;
}>;

export function TabLink({path, selected, disabled, label, children}: Props) {
  if (disabled)
    return (
      <CategoryIconContainer
        role="link"
        aria-label={label}
        aria-disabled="true"
      >
        {children}
      </CategoryIconContainer>
    );
  return (
    <Link to={path}>
      <CategoryIconContainer
        as="a"
        aria-label={label}
        aria-current={selected ? 'page' : undefined}
        $selected={selected}
      >
        {children}
      </CategoryIconContainer>
    </Link>
  );
}
